import { useEffect, useState, type ComponentProps, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useIsPresent } from "motion/react";
import { openBot, useStore, visibleMessages, type Bot } from "@/state/store";
import type { SearchHit } from "@/lib/search-hit";
import { landOnSearchHit } from "@/lib/focus-message";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { imeComposing } from "@/lib/ime-composing";
import { botShowsUnread } from "@/lib/bot-unread";
import { shortcutBots, shortcutTargets, shownBotIds } from "@/lib/sidebar-shortcut-order";
import { applySkinChoice, THEME_SKINS } from "@/lib/skins";
import { restoreBot } from "@/state/server-data/archived-bots";
import { useMessageSearch } from "@/state/server-data/message-search";
import { useProjects } from "@/state/server-data/projects";
import { Badge } from "@/components/atoms/Badge";
import { Button } from "@/components/atoms/Button";
import { MissingDevicesLine } from "@/components/molecules/MissingDevicesLine";
import { SearchList, SearchListField, SearchListRow, SearchListRows } from "@/components/molecules/SearchList";
import { t } from "@/lib/i18n";
import { openCreateBot } from "@/components/organisms/sidebar/CreateBotDialog";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { LazyMenuAvatar } from "@/components/molecules/LazyMenuAvatar";
import { botMatches, botPreview } from "@/components/organisms/sidebar/sidebar-preview";
import { openBotSettingsPage } from "@/components/organisms/bot-panel/panel-link";
import { friendlyError } from "@/lib/plain-error";
import { Window, WindowPresence } from "@/components/molecules/Window";
import { openSettings } from "@/lib/open-settings";
import { localizedTaskTitle } from "@/lib/task-title";
import { botPageCommands, settingsCommands } from "./palette-commands";

const DRAWN_PREVIEW_LETTERS = 500;
const EVERY_CHAT = { limit: 40, typingPauseMs: 150 };

type Command = { id: string; name: string; detail?: string; also?: string; icon: IconName; run: () => void };

type PaletteEntry = { key: string } & (
  | { kind: "bot"; bot: Bot }
  | { kind: "archived"; bot: Bot }
  | { kind: "message"; hit: SearchHit }
  | { kind: "command"; command: Command }
);

const OPEN_EVENT = "tako:open-command-palette";

const IDLE_COMMANDS = new Set(["new-bot", "shortcuts", "settings-general", "settings-texting", "settings-computer"]);

export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

function matchRank(name: string, query: string, also = ""): number {
  if (!query) return 0;
  const text = name.toLowerCase();
  if (text.startsWith(query)) return 0;
  const all = also ? `${text} ${also.toLowerCase()}` : text;
  if (wordsOf(all).some((word) => word.startsWith(query))) return 1;
  if (all.includes(query)) return 2;
  return hasLettersInOrder(text, query) ? 3 : -1;
}

function hasLettersInOrder(text: string, letters: string): boolean {
  let at = 0;
  for (const letter of text) if (letter === letters[at]) at++;
  return at === letters.length;
}

const wordsOf = (text: string) => text.toLowerCase().split(/[\s:._-]+/).filter(Boolean);

function wordsInName(name: string, query: string): number {
  const own = wordsOf(name);
  return wordsOf(query).filter((wanted) => own.some((word) => word.startsWith(wanted))).length;
}

function ranked<T>(items: readonly T[], name: (item: T) => string, query: string, also?: (item: T) => string | undefined): T[] {
  return items
    .map((item, index) => ({ item, index, rank: matchRank(name(item), query, also?.(item)), named: wordsInName(name(item), query) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || b.named - a.named || a.index - b.index)
    .map((entry) => entry.item);
}

function Marked({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<span className="font-semibold">{text.slice(at, at + query.length)}</span>{text.slice(at + query.length)}</>;
}

function Found({ hit: { snippet, matchStart, matchLength } }: { hit: SearchHit }) {
  const matchEnd = matchStart + matchLength;
  return <>{snippet.slice(0, matchStart)}<span className="font-semibold text-ink">{snippet.slice(matchStart, matchEnd)}</span>{snippet.slice(matchEnd)}</>;
}

type RowWords = Pick<ComponentProps<typeof SearchListRow>, "leading" | "title" | "detail" | "trailing" | "kind">;

function conversationOf(hit: SearchHit): string {
  const title = hit.task?.replace(/…$/, "").trim() ?? "";
  return title && !hit.snippet.replace(/^…/, "").startsWith(title) ? localizedTaskTitle(hit.task ?? "") : "";
}

export function CommandPalette({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    onOpenChange?.(open);
  }, [onOpenChange, open]);

  return <WindowPresence>{open && <PaletteWindow key="palette" onClose={() => setOpen(false)} />}</WindowPresence>;
}

function PaletteWindow({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const projects = useProjects().value?.projects ?? [];
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const isOpen = useIsPresent(), [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) { setQuery(""); setPicked(null); }
  }
  const q = query.trim().toLowerCase();

  const { hits: messageHits, missingDevices: missing, isWaiting, whyFailed, askAgain } = useMessageSearch(q, EVERY_CHAT);

  const currentBot = state.bots.find((entry) => entry.id === state.selectedId);
  const places = window.takoDesktop?.workspaces;
  const appearance = t("palette.inSettings", { pane: t("settings.section.appearance") });
  const commands: Command[] = [
    { id: "new-bot", name: t("sidebar.grok.newBot"), icon: "plus", run: () => openCreateBot() },
    ...(places ? [{ id: "switch-place", name: t("palette.switchPlace"), detail: t("palette.switchPlace.detail"), also: t("palette.also.switchPlace"), icon: "chevrons-up-down" as const, run: () => void places.menu().catch(() => {}) }] : []),
    { id: "shortcuts", name: t("sidebar.menu.shortcuts"), detail: t("settings.w6.group.help"), also: t("palette.also.shortcuts"), icon: "keyboard", run: () => dispatch({ type: "toggleShortcuts", open: true }) },
    ...settingsCommands().map(({ target, ...command }): Command => ({ ...command, run: () => dispatch(openSettings(target)) })),
    ...(currentBot ? [{ id: "bot-settings", name: t("sidebar.grok.botSettings"), detail: currentBot.name, icon: "settings-gear" as const, run: () => openBotSettingsPage(dispatch, currentBot.id) }] : []),
    { id: "connect-apps", name: t("sidebar.connectApps"), detail: t("settings.hint.appsPage"), also: t("palette.also.connectApps"), icon: "storefront", run: () => dispatch(openSettings("apps")) },
    { id: "theme-system", name: t("palette.theme", { theme: t("settings.language.system") }), detail: appearance, also: t("palette.also.theme"), icon: "display", run: () => applySkinChoice("system") },
    { id: "theme-dark", name: t("palette.theme", { theme: t("settings.theme.dark") }), detail: appearance, also: t("palette.also.theme"), icon: "moon", run: () => applySkinChoice(THEME_SKINS.dark) },
    { id: "theme-light", name: t("palette.theme", { theme: t("settings.theme.light") }), detail: appearance, also: t("palette.also.theme"), icon: "sun", run: () => applySkinChoice(THEME_SKINS.light) },
    ...(currentBot ? botPageCommands(currentBot.name).map(({ page, ...command }): Command => ({ ...command, run: () => openBotSettingsPage(dispatch, currentBot.id, page) })) : []),
  ];
  const shownCommands = q ? ranked(commands, (command) => command.name, q, (command) => command.also) : commands.filter((command) => IDLE_COMMANDS.has(command.id));
  const activeBots = state.bots.filter((b) => !b.hidden);
  const shownIds = shownBotIds(document.querySelector("[data-sidebar-root]"));
  const liveBots = [...new Set([...shortcutBots(activeBots, shownIds), ...activeBots])];
  const shortcutNumberOf = new Map(shortcutTargets(activeBots, shownIds)
    .map((bot, index) => [bot.id, index + 1]));
  const named = ranked(liveBots, (bot) => bot.name, q);
  const bots = q ? [...named, ...liveBots.filter((bot) => !named.includes(bot) && botMatches(bot, visibleMessages(bot), state.instances, q, projects))] : liveBots;
  const archived = q ? ranked(state.bots.filter((b) => b.hidden), (bot) => bot.name, q) : [];
  const entries: PaletteEntry[] = [
    ...bots.map((bot): PaletteEntry => ({ key: `bot:${bot.id}`, kind: "bot", bot })),
    ...archived.map((bot): PaletteEntry => ({ key: `archived:${bot.id}`, kind: "archived", bot })),
    ...messageHits.map((hit): PaletteEntry => ({ key: `msg:${hit.threadId}:${hit.messageId}`, kind: "message", hit })),
    ...shownCommands.map((command): PaletteEntry => ({ key: `cmd:${command.id}`, kind: "command", command })),
  ];
  const marked = (entries.find((entry) => entry.key === picked) ?? entries[0])?.key ?? null;

  const activate = async (entry: PaletteEntry) => {
    onClose();
    if (entry.kind === "message") {
      try {
        await landOnSearchHit(entry.hit, state, dispatch);
      } catch (error) {
        dispatch({ type: "error", message: friendlyError(error) });
      }
    } else if (entry.kind === "bot") {
      openBot(dispatch, entry.bot);
    } else if (entry.kind === "archived") {
      try {
        const bot = await restoreBot(entry.bot.id);
        dispatch({ type: "botPatched", bot });
        openBot(dispatch, bot);
      } catch (error) {
        dispatch({ type: "error", message: friendlyError(error) });
      }
    } else {
      entry.command.run();
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (imeComposing(event.nativeEvent)) event.stopPropagation();
    else if ((event.metaKey || event.ctrlKey) && /^[1-9]$/.test(event.key)) onClose();
    else if (event.key === "Enter" && !entries.length && whyFailed) void askAgain();
  };

  const tile = (icon: IconName) => (
    <span className="flex size-6 items-center justify-center overflow-hidden rounded-lg bg-ink/6 text-ink-secondary"><Icon name={icon} size={12} /></span>
  );

  const face = (bot: Bot, index: number, key: string) => <LazyMenuAvatar row={index} selected={key === marked} bot={bot} size={24} animated={false} trackPointer={false} />;
  const wordsOf = (entry: PaletteEntry, index: number): RowWords => {
    if (entry.kind === "bot") {
      const { bot, key } = entry;
      const shortcutNumber = shortcutNumberOf.get(bot.id);
      return {
        leading: face(bot, index, key),
        title: <Marked text={bot.name} query={q} />,
        detail: botPreview(bot, visibleMessages(bot), state.instances).slice(0, DRAWN_PREVIEW_LETTERS),
        kind: t("botPanel.section.bot"),
        trailing: (
          <>
            {botShowsUnread(bot) && <span role="img" aria-label={t("sidebar.grok.unreadActivity")} className="size-2 shrink-0 rounded-full bg-accent-text" />}
            {shortcutNumber && <span className="sr-only">{isMacPlatform() ? "Command" : "Ctrl"} {shortcutNumber}</span>}
          </>
        ),
      };
    }
    if (entry.kind === "archived") {
      const { bot, key } = entry;
      return {
        leading: face(bot, index, key),
        title: <Marked text={bot.name} query={q} />,
        detail: t("search.archivedBot"),
        kind: t("sidebar.archived.restore"),
        trailing: <Badge>{t("sidebar.archived.restore")}</Badge>,
      };
    }
    if (entry.kind === "message") {
      const { hit } = entry;
      const conversation = conversationOf(hit);
      return {
        leading: tile("chat-bubbles"),
        title: <>{hit.name}{conversation && <span className="text-ink-secondary"> · {conversation}</span>}</>,
        detail: <Found hit={hit} />,
        kind: t("inbox.subject.message"),
      };
    }
    const { command } = entry;
    return { leading: tile(command.icon), title: command.name, detail: command.detail, kind: t("palette.kind.action") };
  };

  const unavailable = whyFailed ? <>
    <span className="text-label tracking-[-0.08px] text-ink-secondary">{t("search.unavailable")}</span>
    <Button size="row" onClick={() => void askAgain()}>{t("common.tryAgain")}</Button>
  </> : null;

  return (
    <Window
      size="list"
      data-command-palette=""
      data-gallery-allow-clip=""
      aria-label={t("sidebar.search")}
      onClose={onClose}
      className="h-[455px] bg-menu [--radius-window:18px] drawer:[--window-page:var(--color-menu)]"
    >
      <SearchList
        query={query}
        onQueryChange={(next) => { setQuery(next); setPicked(null); }}
        marked={marked}
        onMark={setPicked}
        onPick={(key) => void activate(entries.find((entry) => entry.key === key)!)}
        onEscape={onClose}
      >
        <div className="flex shrink-0 items-center gap-2.5 border-b-[0.5px] border-transparent py-3.5 pl-4 pr-2.5">
          <span className="flex h-5 w-6 shrink-0 items-center justify-center text-ink/52"><Icon name="search" size={16} /></span>
          <SearchListField autoFocus label={t("sidebar.search")} onKeyDown={onKeyDown} className="flex-1 text-body" />
        </div>
        {entries.length > 0 && unavailable && <div role="status" className="flex shrink-0 items-center justify-between gap-2 px-4 pt-2">{unavailable}</div>}
        {entries.length === 0 && q && missing.length ? <div className="flex min-h-0 flex-1 items-center justify-center px-4"><MissingDevicesLine devices={missing} /></div> : entries.length === 0 ? (
          <div role="status" className="flex min-h-0 flex-1 items-center justify-center gap-2 px-4 text-center">
            {unavailable ?? (isWaiting ? null : <span className="text-label tracking-[-0.08px] text-ink-secondary">{t("chat.find.noResults")}</span>)}
          </div>
        ) : (
          <SearchListRows label={t("palette.results")} lateRows={messageHits}>
            {entries.map((entry, index) => <SearchListRow key={entry.key} value={entry.key} data-palette-row={entry.key} {...wordsOf(entry, index)} />)}
          </SearchListRows>
        )}
        {entries.length > 0 && q && <MissingDevicesLine devices={missing} className="px-5 pb-3" />}
      </SearchList>
    </Window>
  );
}
