import type { LocaleKey } from "@/locales";
import type { SendKey } from "./send-key";

export interface ShortcutItem {
  id: string;
  description: LocaleKey;
  macKeys: string[];
  winKeys: string[];
}

export interface ShortcutGroup {
  category: LocaleKey;
  items: ShortcutItem[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    category: "shortcuts.group.navigation",
    items: [
      {
        id: "command-palette",
        description: "shortcuts.search",
        macKeys: ["⌘", "K"],
        winKeys: ["Ctrl", "K"],
      },
      {
        id: "new-bot",
        description: "shortcuts.newBot",
        macKeys: ["⌘", "N"],
        winKeys: ["Ctrl", "N"],
      },
      {
        id: "jump-bot",
        description: "shortcuts.jumpBot",
        macKeys: ["⌘", "1–9"],
        winKeys: ["Ctrl", "1–9"],
      },
      {
        id: "toggle-sidebar",
        description: "shortcuts.toggleSidebar",
        macKeys: ["⌘", "\\"],
        winKeys: ["Ctrl", "\\"],
      },
      {
        id: "switch-bot",
        description: "shortcuts.switchBot",
        macKeys: ["⌘", "⇧", "[ / ]"],
        winKeys: ["Ctrl", "Shift", "[ / ]"],
      },
      {
        id: "find-conversation",
        description: "chat.find",
        macKeys: ["⌘", "F"],
        winKeys: ["Ctrl", "F"],
      },
    ],
  },
  {
    category: "shortcuts.group.chat",
    items: [
      {
        id: "send-message",
        description: "composer.send.message",
        macKeys: ["Return"],
        winKeys: ["Enter"],
      },
      {
        id: "new-line",
        description: "shortcuts.newLine",
        macKeys: ["⇧", "Return"],
        winKeys: ["Shift", "Enter"],
      },
      {
        id: "nest-list-item",
        description: "shortcuts.nestList",
        macKeys: ["Tab / ⇧Tab"],
        winKeys: ["Tab / Shift+Tab"],
      },
      {
        id: "send-follow-up",
        description: "shortcuts.followUp",
        macKeys: ["⌘", "Return"],
        winKeys: ["Ctrl", "Enter"],
      },
      {
        id: "voice-input",
        description: "shortcuts.dictate",
        macKeys: ["⌘", "D"],
        winKeys: ["Ctrl", "D"],
      },
      {
        id: "stop-bot",
        description: "shortcuts.stopBot",
        macKeys: ["⌘", "."],
        winKeys: ["Ctrl", "."],
      },
      {
        id: "stop-all-bots",
        description: "shortcuts.stopAll",
        macKeys: ["⌥", "⌘", "."],
        winKeys: ["Ctrl", "Alt", "."],
      },
      {
        id: "ask-about-selection",
        description: "shortcuts.askSelection",
        macKeys: ["⌘", "L"],
        winKeys: ["Ctrl", "L"],
      },
      {
        id: "edit-last-message",
        description: "shortcuts.editLast",
        macKeys: ["↑"],
        winKeys: ["↑"],
      },
      {
        id: "close-panel",
        description: "common.close",
        macKeys: ["Esc"],
        winKeys: ["Esc"],
      },
      {
        id: "shortcuts-cheat-sheet",
        description: "sidebar.menu.shortcuts",
        macKeys: ["⌘", "/"],
        winKeys: ["Ctrl", "/"],
      },
    ],
  },
  {
    category: "shortcuts.group.calls",
    items: [
      {
        id: "live-call-mute",
        description: "shortcuts.mute",
        macKeys: ["⌘", "⇧", "M"],
        winKeys: ["Ctrl", "Shift", "M"],
      },
      {
        id: "live-call-hang-up",
        description: "shortcuts.hangUp",
        macKeys: ["⌘", "⇧", "H"],
        winKeys: ["Ctrl", "Shift", "H"],
      },
    ],
  },
  {
    category: "shortcuts.group.sidebar",
    items: [
      {
        id: "reorder-section",
        description: "shortcuts.moveSection",
        macKeys: ["⌥", "↑ / ↓"],
        winKeys: ["Alt", "↑ / ↓"],
      },
    ],
  },
];

type Keys = Pick<ShortcutItem, "macKeys" | "winKeys">;
const ENTER: Keys = { macKeys: ["Return"], winKeys: ["Enter"] };
const SHIFT_ENTER: Keys = { macKeys: ["⇧", "Return"], winKeys: ["Shift", "Enter"] };
const MOD_ENTER: Keys = { macKeys: ["⌘", "Return"], winKeys: ["Ctrl", "Enter"] };
const SEND_ROWS: Record<Exclude<SendKey, "enter">, [Keys, Keys, Keys]> = {
  "shift-enter": [SHIFT_ENTER, ENTER, MOD_ENTER],
  "mod-enter": [MOD_ENTER, ENTER, { macKeys: ["⌘", "⇧", "Return"], winKeys: ["Ctrl", "Shift", "Enter"] }],
};

export function shortcutGroupsFor(sendKey: SendKey): readonly ShortcutGroup[] {
  if (sendKey === "enter") return SHORTCUT_GROUPS;
  const [send, newLine, followUp] = SEND_ROWS[sendKey];
  return SHORTCUT_GROUPS.map((group) => ({
    ...group,
    items: group.items.map((item) =>
      item.id === "send-message" ? { ...item, ...send }
        : item.id === "new-line" ? { ...item, ...newLine }
          : item.id === "send-follow-up" ? { ...item, ...followUp }
            : item),
  }));
}

export function isSidebarToggle(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">): boolean {
  return !event.defaultPrevented && event.key === "\\" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey;
}

/**
 * The step of ⌘⇧] / ⌘⇧[ (Ctrl+Shift outside macOS) through the bots: 1, -1, or null for any other key. Outside
 * macOS, Shift turns the key into "}" / "{", so those count too. The physical key (`code`) is not used: on many
 * layouts BracketRight types another character.
 */
export function botCycleStep(event: Pick<KeyboardEvent, "key">): 1 | -1 | null {
  if (event.key === "]" || event.key === "}") return 1;
  if (event.key === "[" || event.key === "{") return -1;
  return null;
}

export function shouldOpenKeyboardShortcuts(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.altKey) return false;
  const helpKey = event.key === "?" && !event.metaKey && !event.ctrlKey;
  const helpChord = event.key === "/" && (event.metaKey || event.ctrlKey) && !event.shiftKey;
  if (!helpKey && !helpChord) return false;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return true;
  if (target.closest("dialog, [role=dialog]")) return false;
  // a bare ? is typing in a field; the ⌘/ chord isn't, and focus sits in the composer most of the time
  return helpChord || !(target.isContentEditable || target.closest("input, textarea, select"));
}

export function isMacPlatform(): boolean {
  if (typeof window !== "undefined" && window.takoDesktop?.platform) {
    return window.takoDesktop.platform === "darwin";
  }
  if (typeof navigator !== "undefined" && navigator.userAgent) {
    return navigator.userAgent.includes("Mac");
  }
  return true;
}

export function shortcutKeysForPlatform(
  item: ShortcutItem,
  isMac: boolean = isMacPlatform(),
): string[] {
  return isMac ? item.macKeys : item.winKeys;
}

