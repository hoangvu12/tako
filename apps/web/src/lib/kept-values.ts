import { useContext, useSyncExternalStore } from "react";

import { api, StoreContext } from "@/state/store";
import { appSetting } from "../../../../packages/shared/app-settings-list";
import type { KeptValue } from "../../../../packages/shared/kept-values";
import { settingLabel, settingValue } from "../../../../packages/shared/settings-change";
import { t } from "./i18n";
import { listenLiveFrames } from "./live-events";
import { settingWords } from "./settings-change";

const ROUTE = "/api/kept-values";
const MAY_CHANGE = new Set<string>(["config", "ui-prefs", "contacts", "mailboxes", "lists.stale"]);
const NOT_LISTED: Readonly<Partial<Record<string, () => string>>> = {
  "profile.email": () => t("phone.signIn.email"),
  "profile.avatarUrl": () => t("settings.profile.avatar.choose"),
};

let kept: readonly KeptValue[] = [];
const listeners = new Set<() => void>();
const show = (answer: { kept: KeptValue[] }) => {
  if (JSON.stringify(answer.kept) === JSON.stringify(kept)) return;
  kept = answer.kept;
  for (const listener of listeners) listener();
};
const load = () => api<{ kept: KeptValue[] }>(ROUTE, { background: true }).then(show, () => {});

/** Read when the app starts, so a page that shows one opens with it in place. */
export function startKeptValues(): void {
  void load();
  listenLiveFrames({
    onFrame: (frame) => { if (MAY_CHANGE.has(frame.kind === "list.changed" ? frame.list : frame.kind)) void load(); },
    onMissedFrames: () => void load(),
  });
}

export const answerKept = async (ids: readonly string[], use: boolean): Promise<void> => {
  for (const id of ids) show(await api<{ kept: KeptValue[] }>(use ? `${ROUTE}/${id}/use` : `${ROUTE}/${id}`, { method: use ? "POST" : "DELETE" }));
};

const useKept = (): readonly KeptValue[] => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => kept, () => kept);

export const useKeptVersions = (of: "contact" | "mailbox", entry: string) => {
  const same = entry.toLowerCase();
  return useKept().filter((one) => one.of === of && one.entry.toLowerCase() === same);
};

export interface KeptChoice { ids: string[]; label: string; from: string; at: number; value?: string }

/** The other devices' choices Settings can show, one for each row and device even where a row keeps two settings. */
export function useKeptChoices(): KeptChoice[] {
  const all = useKept();
  const words = settingWords(useContext(StoreContext)?.state.instances ?? []);
  const choices = new Map<string, KeptChoice>();
  for (const { id, of, name, value, from, at } of all) {
    if (of !== "setting") continue;
    const setting = name.startsWith("ui.") ? name.replace("ui.", "screen.") : `config.${name}`;
    const row = { setting, from: value, to: value };
    const own = NOT_LISTED[name];
    if (!own && !appSetting(setting)) continue;
    const label = own ? own() : settingLabel(row, words);
    const shown = name === "profile.avatarUrl" ? undefined : own ? String(value) : settingValue(row, "from", words);
    const key = JSON.stringify([label, from, shown]);
    const known = choices.get(key);
    if (known) known.ids.push(id);
    else choices.set(key, { ids: [id], label, from, at, ...(shown === undefined ? {} : { value: shown }) });
  }
  return [...choices.values()];
}
