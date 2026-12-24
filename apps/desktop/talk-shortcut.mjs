import { createShortcut } from "./shortcut.mjs";
import { DEFAULT_TALK_KEY, TALK_KEYS } from "./talk-keys.mjs";

const KEY_LIST = Object.entries(TALK_KEYS).map(([id, { label }]) => ({ id, label }));

export const TALK_SHORTCUT_UNAVAILABLE = Object.freeze({ available: false, enabled: false, key: DEFAULT_TALK_KEY, keys: KEY_LIST, taken: false });

export function createTalkShortcut({ globalShortcut, prefs, available, onPress }) {
  const saved = { isOn: prefs.talkShortcut, turn: prefs.setTalkShortcut, key: prefs.talkKey, setKey: prefs.setTalkKey };
  return {
    ...createShortcut({ globalShortcut, keys: TALK_KEYS, saved, available, onPress }),
    releaseModifiers: () => [...TALK_KEYS[prefs.talkKey()].release],
  };
}

const GONE = ["destroyed", "render-process-gone", "did-navigate"];

export function createCallPresence() {
  const calling = new Map();
  const forget = sender => {
    const stop = calling.get(sender);
    if (!stop) return;
    calling.delete(sender);
    stop();
  };
  return {
    set(sender, active) {
      if (!active) return forget(sender);
      if (calling.has(sender)) return;
      const gone = () => forget(sender);
      for (const event of GONE) sender.on(event, gone);
      calling.set(sender, () => { for (const event of GONE) sender.removeListener(event, gone); });
    },
    active: () => calling.size > 0,
  };
}
