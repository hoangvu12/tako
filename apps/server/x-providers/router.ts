// x_search's routes in order, per ask. Each route has a breaker per kind of ask: five failures in a row, or half of the
// last twenty within five minutes on a steady route, open it for five minutes, then one real ask tries it again. Answers are kept
// briefly and identical asks in flight share one read. An empty list from a route that cannot vouch for it is looked
// past; when every route fails the answer is an error, never an empty list, so a watch keeps its sinceId and catches
// up next time.
import { trail } from "../trail.ts";
import { openOnX, X_MESSAGES, XResearchError, type XPostList, type XPostWithReplies, type XProfile, type XResearchClient, type XResearchErrorCode } from "../x-research.ts";
import type { XSessionProvider } from "./session.ts";
import { XSkip, type PostInput, type SearchInput, type UserPostsInput, type XAction, type XCall, type XProvider, type XProviderId } from "./types.ts";

export type XAsk = XAction | "postReplies";

/** The routes tried for each ask, first to last. */
export const X_CHAINS: Readonly<Record<XAsk, readonly XProviderId[]>> = {
  search: ["session", "treg", "nitter"],
  userPosts: ["session", "fxtwitter", "nitter", "treg"],
  post: ["syndication", "fxtwitter", "oembed", "session", "treg"],
  postReplies: ["session", "fxtwitter", "treg"],
  profile: ["fxtwitter", "session", "treg"],
};

const TIMEOUT_MS: Readonly<Record<XProviderId, number>> = { session: 60_000, treg: 36_000, nitter: 14_000, fxtwitter: 8_000, syndication: 10_000, oembed: 10_000 };
const BREAKER = { streak: 5, window: 20, minCalls: 10, rate: 0.5, windowMs: 5 * 60_000, openMs: 5 * 60_000 };
const MIRRORS: ReadonlySet<XProviderId> = new Set(["fxtwitter", "nitter"]);
const JUDGED_BY_STREAK_ONLY: ReadonlySet<XProviderId> = new Set(["nitter"]);
const CACHE_ENTRIES = 500;
/** Failures that say a route is unwell; others (a bad query, a missing post, a key to fix) are the ask's. */
const UNWELL: ReadonlySet<XResearchErrorCode> = new Set(["unavailable", "rate_limited", "in_progress"]);
/** The person's to fix, and worth saying over "X isn't answering" when nothing else answered. */
const ACTIONABLE: ReadonlySet<XResearchErrorCode> = new Set(["bad_key", "no_credit"]);

type Answer = XPostList | XPostWithReplies | XProfile;
type Walked = { answer: Answer } | { error: XResearchError };

interface Breaker { results: Array<{ at: number; ok: boolean }>; streak: number; openUntil: number; trying: boolean }

export interface XRouterOptions {
  providers: readonly XProvider[];
  session?: XSessionProvider;
  now?: () => number;
  timeoutMs?: Partial<Record<XProviderId, number>>;
}

export interface XProviderHealth { id: XProviderId; ask: XAsk; state: "closed" | "open" | "half-open"; streak: number; recent: number; failed: number }

export function cacheMs(action: XAction, input: { sort?: string; replies?: boolean }): number {
  if (action === "search") return input.sort === "top" ? 10 * 60_000 : 60_000;
  if (action === "userPosts") return 60_000;
  if (action === "post" && input.replies) return 2 * 60_000;
  return 15 * 60_000;
}

function isList(answer: Answer): answer is XPostList {
  return Array.isArray((answer as XPostList).posts);
}

const joined = (...notes: Array<string | undefined>) => notes.filter(Boolean).join(" ");

const withoutReplies = (alone: XPostWithReplies): XPostWithReplies => ({ ...alone, note: joined(alone.note, X_MESSAGES.repliesMissing) });

function isEmpty(answer: Answer): boolean {
  return isList(answer) && answer.posts.length === 0;
}

export class XRouter {
  readonly #providers = new Map<XProviderId, XProvider>();
  readonly #session: XSessionProvider | undefined;
  readonly #now: () => number;
  readonly #timeouts: Record<XProviderId, number>;
  readonly #breakers = new Map<string, Breaker>();
  readonly #cache = new Map<string, { until: number; answer: Answer }>();
  readonly #flying = new Map<string, Promise<Walked>>();

  constructor(options: XRouterOptions) {
    for (const provider of options.providers) this.#providers.set(provider.id, provider);
    if (options.session) this.#providers.set("session", options.session);
    this.#session = options.session;
    this.#now = options.now ?? Date.now;
    this.#timeouts = { ...TIMEOUT_MS, ...options.timeoutMs };
  }

  /** The X client one tool call uses. */
  client(call: XCall): XResearchClient {
    return {
      search: (input) => this.#ask("search", input, call, openOnX(input), (provider, c) => provider.search?.(input, c)) as Promise<XPostList>,
      userPosts: (input) => this.#ask("userPosts", input, call, openOnX({ handle: input.handle }), (provider, c) => provider.userPosts?.(input, c)) as Promise<XPostList>,
      post: (input) => this.#post(input, call),
      profile: (handle) => this.#ask("profile", { handle }, call, openOnX({ handle }), (provider, c) => provider.profile?.(handle, c)) as Promise<XProfile>,
    };
  }

  health(): XProviderHealth[] {
    return [...this.#breakers.entries()].map(([key, breaker]) => {
      const [id, ask] = key.split(":") as [XProviderId, XAsk];
      const recent = this.#recent(breaker);
      return { id, ask, state: this.#state(breaker), streak: breaker.streak, recent: recent.length, failed: recent.filter((result) => !result.ok).length };
    });
  }

  async #post(input: PostInput, call: XCall): Promise<XPostWithReplies> {
    const read = (asked: PostInput) => this.#ask("post", asked, call, openOnX(asked), (provider, c) => provider.post?.(asked, c)) as Promise<XPostWithReplies>;
    if (!input.replies) return read(input);
    try {
      return await read(input);
    } catch (error) {
      const alone = await read({ ...input, replies: false }).catch(() => { throw error; });
      return withoutReplies(alone);
    }
  }

  async #ask(action: XAction, input: SearchInput | UserPostsInput | PostInput | { handle: string }, call: XCall, link: string, run: (provider: XProvider, call: XCall) => Promise<Answer> | undefined): Promise<Answer> {
    const first = await this.#readWithOneSignIn(action, input, call, link, run);
    if ("answer" in first) return first.answer;
    const mayOfferOwnSignIn = (action === "search" || action === "userPosts") && (input as { sinceId?: string }).sinceId === undefined;
    if (mayOfferOwnSignIn && this.#session && (await this.#session.askable(call)) && (await this.#session.ask(call))) {
      const again = await this.#readWithOneSignIn(action, input, call, link, run);
      if ("answer" in again) return again.answer;
    }
    throw first.error;
  }

  async #readWithOneSignIn(action: XAction, input: object, call: XCall, link: string, run: (provider: XProvider, call: XCall) => Promise<Answer> | undefined): Promise<Walked> {
    const live = (await this.#session?.usable(call)) ?? null;
    const paidBy = call.credential?.api ?? "";
    const key = `${action}\n${JSON.stringify(input)}\n${live?.key ?? ""}\n${paidBy}`;
    const kept = this.#cache.get(key);
    if (kept && kept.until > this.#now()) return { answer: kept.answer };
    const flying = this.#flying.get(key);
    if (flying) return flying;
    const work = this.#chain(action, input, call, link, run, live !== null).then((walked) => {
      this.#cache.delete(key);
      if ("error" in walked) return walked;
      const { answer } = walked;
      const isWhole = !(isList(answer) && answer.note === X_MESSAGES.paced) && !(answer.note?.endsWith(X_MESSAGES.repliesMissing));
      if (isWhole) this.#cache.set(key, { until: this.#now() + cacheMs(action, input as { sort?: string; replies?: boolean }), answer });
      for (const [oldest] of this.#cache) {
        if (this.#cache.size <= CACHE_ENTRIES) break;
        this.#cache.delete(oldest);
      }
      return walked;
    }).finally(() => this.#flying.delete(key));
    this.#flying.set(key, work);
    return work;
  }

  async #chain(action: XAction, input: object, call: XCall, link: string, run: (provider: XProvider, call: XCall) => Promise<Answer> | undefined, personal: boolean): Promise<Walked> {
    const ask: XAsk = action === "post" && (input as { replies?: boolean }).replies ? "postReplies" : action;
    let emptyAnswer: Answer | null = null;
    let partial: Answer | null = null;
    let notFound: XResearchError | null = null;
    let refused: XResearchError | null = null;
    let actionable: XResearchError | null = null;
    let paced = false;
    let tell: string | undefined;
    for (const id of X_CHAINS[ask]) {
      const provider = this.#providers.get(id);
      if (!provider || (provider.personal && !personal)) continue;
      const breakerKey = `${id}:${ask}`;
      const breaker = this.#breaker(breakerKey);
      if (!this.#admit(breaker)) continue;
      const started = this.#now();
      let answer: Answer | undefined;
      try {
        answer = await this.#within(id, async (signal) => run(provider, { ...call, signal }));
      } catch (error) {
        breaker.trying = false;
        if (error instanceof XSkip) {
          if (error.reason === "paced") paced = true;
          tell ??= error.tell;
          continue;
        }
        const failure = error instanceof XResearchError ? error : new XResearchError("unavailable", X_MESSAGES.unavailable);
        this.#outcome(breaker, id, ask, UNWELL.has(failure.code) ? "err" : "ok", started, failure.code);
        // One route refusing the query (its own operators, its own rules) leaves the others to try it.
        if (failure.code === "bad_input") refused ??= failure;
        else if (failure.code === "not_found") notFound ??= failure;
        else if (ACTIONABLE.has(failure.code) || (failure.code === "rate_limited" && id === "treg")) actionable ??= failure;
        continue;
      }
      breaker.trying = false;
      if (answer === undefined) continue;
      const withNote = tell ? { ...answer, note: joined(tell, answer.note) } : answer;
      const lacksReplies = ask === "postReplies" && !(withNote as XPostWithReplies).replies;
      const leavesGap = MIRRORS.has(id) && isList(answer) && answer.more && (input as { sinceId?: string }).sinceId !== undefined;
      if (lacksReplies || leavesGap) {
        this.#outcome(breaker, id, ask, lacksReplies ? "empty" : "ok", started);
        partial ??= withNote;
        continue;
      }
      // An empty list is an answer when the ask was for what is new since a post, or when the route speaks for X.
      if (isEmpty(answer) && !provider.emptyIsAnswer && (input as { sinceId?: string }).sinceId === undefined) {
        this.#outcome(breaker, id, ask, "empty", started);
        emptyAnswer ??= withNote;
        continue;
      }
      this.#outcome(breaker, id, ask, "ok", started);
      return { answer: withNote };
    }
    if (partial) return { answer: isList(partial) ? partial : withoutReplies(partial as XPostWithReplies) };
    if (emptyAnswer) return { answer: emptyAnswer };
    if (notFound) return { error: notFound };
    if (refused) return { error: refused };
    if (actionable) return { error: actionable };
    if (paced) return { answer: { more: false, note: X_MESSAGES.paced, posts: [] } };
    return { error: new XResearchError("unavailable", X_MESSAGES.allDown(link)) };
  }

  #within<T>(id: XProviderId, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const givenUp = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new XResearchError("unavailable", X_MESSAGES.unavailable));
        givenUp.abort();
      }, this.#timeouts[id]);
      timer.unref?.();
    });
    return Promise.race([work(givenUp.signal), late]).finally(() => clearTimeout(timer));
  }

  #breaker(key: string): Breaker {
    let breaker = this.#breakers.get(key);
    if (!breaker) this.#breakers.set(key, breaker = { results: [], streak: 0, openUntil: 0, trying: false });
    return breaker;
  }

  #state(breaker: Breaker): "closed" | "open" | "half-open" {
    if (breaker.openUntil === 0) return "closed";
    return this.#now() < breaker.openUntil ? "open" : "half-open";
  }

  /** Closed lets every ask through; open none; half-open one at a time. */
  #admit(breaker: Breaker): boolean {
    const state = this.#state(breaker);
    if (state === "closed") return true;
    if (state === "open" || breaker.trying) return false;
    breaker.trying = true;
    return true;
  }

  #recent(breaker: Breaker) {
    const since = this.#now() - BREAKER.windowMs;
    return breaker.results.filter((result) => result.at >= since).slice(-BREAKER.window);
  }

  #outcome(breaker: Breaker, id: XProviderId, ask: XAsk, outcome: "ok" | "err" | "empty", started: number, code?: string): void {
    const ms = this.#now() - started;
    trail("x.provider", { provider: id, action: ask, outcome, ms, ...(code ? { code } : {}) });
    if (outcome === "empty") {
      breaker.streak = 0;
      return;
    }
    const ok = outcome === "ok";
    breaker.results.push({ at: this.#now(), ok });
    if (breaker.results.length > BREAKER.window * 2) breaker.results.splice(0, breaker.results.length - BREAKER.window);
    breaker.streak = ok ? 0 : breaker.streak + 1;
    const wasOpen = breaker.openUntil !== 0;
    if (ok) {
      if (wasOpen) trail("x.provider.breaker", { provider: id, action: ask, state: "closed" });
      breaker.openUntil = 0;
      return;
    }
    const recent = this.#recent(breaker);
    const failed = recent.filter((result) => !result.ok).length;
    if (wasOpen || breaker.streak >= BREAKER.streak || (!JUDGED_BY_STREAK_ONLY.has(id) && recent.length >= BREAKER.minCalls && failed / recent.length >= BREAKER.rate)) {
      breaker.openUntil = this.#now() + BREAKER.openMs;
      trail("x.provider.breaker", { provider: id, action: ask, state: "open", streak: breaker.streak, failed, recent: recent.length });
    }
  }
}
