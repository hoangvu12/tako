import { KeyRound } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { MentionText } from "./MentionText";
import type { MentionPeer } from "@/lib/mentions";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { botOpensTo, openBot, openThread, type Action, type AppState, type Bot, type ThreadTarget } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { activeLocale, t } from "@/lib/i18n";
import { mayHoldThreadRef, parseBotRefUrl, parseThreadRefUrl, resolveThreadRefAddress, splitThreadRefsForDisplay, type ThreadRefCandidate } from "@/lib/thread-refs";
import { splitVaultRefs } from "../../../../../../packages/shared/vault-ref";

export interface ThreadRefsValue {
  threads: ThreadRefCandidate[];
  currentBotId?: string;
}

export const ThreadRefsContext = createContext<ThreadRefsValue>({ threads: [] });

export function useThreadRefs(): ThreadRefsValue {
  return useContext(ThreadRefsContext);
}

export function PreferThreadsOf({ botId, children }: { botId: string; children: ReactNode }) {
  const { threads } = useThreadRefs();
  const value = useMemo(() => ({ threads, currentBotId: botId }), [threads, botId]);
  return <ThreadRefsContext.Provider value={value}>{children}</ThreadRefsContext.Provider>;
}

export function collectThreadRefs(
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "tasks">>,
): ThreadRefCandidate[] {
  const refs: ThreadRefCandidate[] = [];
  for (const bot of bots) {
    for (const task of bot.tasks ?? []) {
      refs.push({ botId: bot.id, botName: bot.name, threadId: task.threadId, title: task.title, activeAt: task.createdAt });
    }
  }
  return refs;
}

const threadsIn = (state: AppState) => ({ locale: activeLocale(), threads: collectThreadRefs(state.bots) });
const isSameThread = (one: ThreadRefCandidate, other: ThreadRefCandidate | undefined) => one.threadId === other?.threadId && one.botId === other.botId
  && one.title === other.title && one.activeAt === other.activeAt && one.botName === other.botName;
const areSameThreads = (before: ReturnType<typeof threadsIn>, after: ReturnType<typeof threadsIn>) => before.locale === after.locale
  && before.threads.length === after.threads.length && before.threads.every((one, index) => isSameThread(one, after.threads[index]));

export function ThreadRefsProvider({ children }: { children: ReactNode }) {
  const { threads } = useStorePart(threadsIn, areSameThreads);
  const currentBotId = useStorePart((state) => state.selectedId);
  const value = useMemo(() => ({ threads, currentBotId }), [threads, currentBotId]);
  return <ThreadRefsContext.Provider value={value}>{children}</ThreadRefsContext.Provider>;
}

export interface ThreadLinkTarget extends ThreadTarget {
  title: string;
  botName: string;
}

export function ThreadLink({ target, ambiguous, children }: { target: ThreadLinkTarget; ambiguous: boolean; children?: ReactNode }) {
  const store = useStoreRef();
  return (
    <Pressable
      data-thread-link={target.threadId}
      onClick={() => openThread(store.dispatch, target, store.state())}
      title={ambiguous ? t("chat.openThreadOn", { title: target.title, name: target.botName }) : t("chat.openThread", { title: target.title })}
      className="inline break-words text-start text-accent underline decoration-accent/40 hover:decoration-accent"
    >
      {children}
    </Pressable>
  );
}

/** Security: a link from outside the app only navigates. */
export function openChatLink(dispatch: (action: Action) => void, link: string, state: AppState, threadsShown = false): boolean {
  const openOwner = (id: string) => {
    const bot = state.bots.find((candidate) => candidate.id === id);
    if (bot) {
      openBot(dispatch, bot, threadsShown);
      return { name: bot.name, threadId: botOpensTo(bot, threadsShown) };
    }
  };
  const ownerAddress = parseBotRefUrl(link);
  if (ownerAddress) {
    const owner = openOwner(ownerAddress.botId);
    if (owner) {
      if (owner.threadId) dispatch({ type: "revealThread", threadId: owner.threadId });
      return true;
    }
    showLinkNotice(dispatch, state, { kind: "bot-gone", botName: null });
    return false;
  }
  const address = parseThreadRefUrl(link);
  const ref = address ? resolveThreadRefAddress(collectThreadRefs(state.bots), address) : null;
  if (ref) return openThread(dispatch, ref, state, threadsShown);
  const owner = address?.botId ? openOwner(address.botId) : undefined;
  if (owner) {
    dispatch({ type: "notice", notice: { kind: "thread-gone", botName: owner.name } });
  } else {
    showLinkNotice(dispatch, state, { kind: "thread-gone", botName: null });
  }
  return false;
}

function showLinkNotice(dispatch: (action: Action) => void, state: AppState, notice: NonNullable<AppState["notice"]>) {
  if (state.activeView !== "chat" && state.selectedId) dispatch({ type: "select", id: state.selectedId });
  dispatch({ type: "notice", notice });
}

export function threadLinkFromProps(props: Record<string, unknown>): { target: ThreadLinkTarget; ambiguous: boolean } | null {
  const threadId = props["data-thread-id"];
  if (typeof threadId !== "string") return null;
  const text = (key: string) => {
    const value = props[key];
    return typeof value === "string" ? value : "";
  };
  return {
    target: { threadId, botId: text("data-thread-bot"), title: text("data-thread-title"), botName: text("data-thread-bot-name") },
    ambiguous: props["data-thread-ambiguous"] === "true",
  };
}

function VaultRefChip({ name }: { name: string }) {
  return (
    <span data-vault-ref={name} title={t("composer.vault.chip", { name })}
      className="ui-chip max-w-full border border-transparent bg-panel align-middle text-ink-secondary">
      <KeyRound size={12} aria-hidden="true" />
      <span className="truncate">{name}</span>
    </span>
  );
}

export function ThreadRefText({ text, peers }: {
  text: string; peers?: readonly MentionPeer[];
}) {
  const spans = useMemo(() => splitVaultRefs(text), [text]);
  return <>{spans.map((span, index) => span.name
    ? <VaultRefChip key={index} name={span.name} />
    : mayHoldThreadRef(span.text) ? <ThreadRefRuns key={index} text={span.text} peers={peers} />
      : <MentionText key={index} text={span.text} peers={peers ?? []} links="open" />)}</>;
}

function ThreadRefRuns({ text, peers }: { text: string; peers?: readonly MentionPeer[] }) {
  const { threads, currentBotId } = useThreadRefs();
  const spans = useMemo(() => splitThreadRefsForDisplay(text, threads, currentBotId), [text, threads, currentBotId]);
  const plain = (run: string, key: number) =>
    <MentionText key={key} text={run} peers={peers ?? []} links="open" />;
  if (!spans.some((span) => span.ref)) return plain(text, 0);
  return (
    <>
      {spans.map((span, index) => (span.ref
        ? <ThreadLink key={index} target={span.ref} ambiguous={span.ref.ambiguous}>{span.text}</ThreadLink>
        : plain(span.text, index)))}
    </>
  );
}
