/** A filled password or code that may still be on the page at `url`. Page scripts there are refused for `ms`; with
 * `clear`, until `clear` has emptied it, run once `ms` pass. */
export interface SecretHold {
  url: string;
  ms: number;
  clear?: () => Promise<void>;
  unsentStands?: () => Promise<boolean>;
  /** The tab it was typed in, where a browser names its tabs: a page in any other tab neither meets nor ends the hold. */
  tab?: string;
  /** What the bot is told instead of SECRET_ON_PAGE. */
  note?: string;
}

type Hold = { url: string; until: number; clears: boolean; tab: string | null; note: string | null; unsentStands?: () => Promise<boolean>; timer?: NodeJS.Timeout };

const inTab = (hold: Hold, tab: string | undefined) => hold.tab === null || tab === undefined || tab === hold.tab;
const samePage = (a: string, b: string) => a.split("#", 1)[0] === b.split("#", 1)[0];

export const SECRET_ON_PAGE = "A saved password was just filled on this page, so agent_browser_eval is refused here for now. Submit the form or open another page first; to read this page, use agent_browser_snapshot or agent_browser_get_text.";
/** Told to the bot when a page script is refused on a page the person typed into beside it. */
export const PERSON_TYPED_ON_PAGE = "The person typed on this page while you worked, maybe a password, so agent_browser_eval is refused here for now. Read the page with agent_browser_snapshot or agent_browser_get_text instead.";
export const NO_PICTURE = "A filled password or one-time code stands on this page, so no picture of it is taken. Send the form first (agent_browser_press with Enter, or agent_browser_click), or read the page with agent_browser_snapshot. What was not sent is cleared a minute after it was filled.";
const PICTURE_LAG_MS = 500;
/** How long a page the person typed into keeps page scripts away: what they typed may be a password. */
export const PERSON_TYPED_MS = 10 * 60_000;

/** Per browser session, the pages fills left secrets on. `runClear` runs a clear in the browser's lane and says whether
 * it ran. */
export class SecretHolds {
  private readonly holds = new Map<string, Hold[]>();
  private readonly typing = new Set<string>();
  private readonly watched = new Set<string>();
  private readonly runClear: (session: string, clear: () => Promise<void>) => Promise<boolean>;
  private readonly live: { hide(session: string, hidden: boolean): void | Promise<void>; frontTab?(session: string): string | undefined };

  constructor(runClear: (session: string, clear: () => Promise<void>) => Promise<boolean>, live: { hide(session: string, hidden: boolean): void | Promise<void>; frontTab?(session: string): string | undefined }) {
    this.runClear = runClear;
    this.live = live;
  }

  async whileTyping<T extends { held?: SecretHold }>(session: string, fill: () => Promise<T>): Promise<T> {
    this.typing.add(session);
    try {
      await this.live.hide(session, true);
      const filled = await fill();
      if (filled.held) this.hold(session, filled.held);
      return filled;
    } finally {
      this.typing.delete(session);
      void this.showWhenGone(session);
    }
  }

  async leftOnPage(session: string, held: SecretHold): Promise<void> {
    this.hold(session, held);
    if (!held.unsentStands) return;
    await this.live.hide(session, true);
    void this.showWhenGone(session);
  }

  private async showWhenGone(session: string): Promise<void> {
    if (this.watched.has(session)) return;
    this.watched.add(session);
    try {
      let hides: boolean;
      do {
        hides = await this.hidesPage(session, this.live.frontTab?.(session));
        await new Promise((resolve) => { setTimeout(resolve, PICTURE_LAG_MS).unref(); });
        await this.live.hide(session, hides || this.typing.has(session));
      } while (hides || this.typing.has(session) || this.current(session).some((hold) => hold.unsentStands));
    } finally {
      this.watched.delete(session);
    }
  }

  async hidesPage(session: string, tab?: string): Promise<boolean> {
    if (this.typing.has(session)) return true;
    for (const hold of this.current(session)) if (hold.unsentStands && inTab(hold, tab) && await hold.unsentStands()) return true;
    return false;
  }

  private current(session: string): Hold[] {
    for (const hold of this.holds.get(session) ?? []) if (!hold.clears && Date.now() >= hold.until) this.end(session, hold);
    return this.holds.get(session) ?? [];
  }

  private end(session: string, ended: Hold): void {
    const left = (this.holds.get(session) ?? []).filter((hold) => hold !== ended);
    if (left.length) this.holds.set(session, left);
    else this.holds.delete(session);
  }

  hold(session: string, held: SecretHold): void {
    const hold: Hold = { url: held.url, until: Date.now() + held.ms, clears: Boolean(held.clear), tab: held.tab ?? null, note: held.note ?? null, unsentStands: held.unsentStands };
    const clear = held.clear;
    if (clear) {
      hold.timer = setTimeout(() => {
        hold.timer = undefined;
        // A clear that could not run (a person holds the browser, or it stayed busy) leaves the hold until the page moves.
        void this.runClear(session, clear).then((ran) => { if (ran) this.end(session, hold); }, () => undefined);
      }, held.ms);
      hold.timer.unref();
    }
    const others = this.current(session).filter((other) => other.timer || other.tab !== hold.tab || (other.clears && !samePage(other.url, hold.url)));
    this.holds.set(session, [...others, hold]);
  }

  /** Fails closed: a page whose address cannot be read counts as the page that holds the secret. */
  async refuses(session: string, pageUrl: () => Promise<string>, tab?: string): Promise<boolean> {
    const holds = this.current(session).filter((hold) => inTab(hold, tab));
    if (!holds.length) return false;
    const url = await pageUrl();
    if (!url || holds.some((hold) => samePage(url, hold.url))) return true;
    for (const hold of holds) if (!hold.clears) this.end(session, hold);
    return false;
  }

  /** The person typed on `url` beside the bot: page scripts there are refused as after a fill, since it may be a password.
   * A fill's own hold is never replaced by it. */
  personTyped(session: string, url: string, note: string, tab?: string): void {
    if (!url || this.current(session).some((hold) => hold.note !== note)) return;
    this.hold(session, { url, ms: PERSON_TYPED_MS, note, ...(tab ? { tab } : {}) });
  }

  /** What the bot is told when `refuses` says yes; read before asking, which may end the hold. */
  note(session: string): string | null {
    return this.holds.get(session)?.at(-1)?.note ?? null;
  }

  drop(session: string): void {
    for (const hold of this.holds.get(session) ?? []) clearTimeout(hold.timer);
    this.holds.delete(session);
  }

  sessions(): string[] {
    return [...this.holds.keys()];
  }
}
