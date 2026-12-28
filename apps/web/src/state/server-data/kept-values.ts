import { t } from "@/lib/i18n";
import { settingWords } from "@/lib/settings-change";
import { appSetting } from "../../../../../packages/shared/app-settings-list";
import type { KeptValue } from "../../../../../packages/shared/kept-values";
import { settingLabel, settingValue } from "../../../../../packages/shared/settings-change";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

const NOT_LISTED: Readonly<Partial<Record<string, () => string>>> = {
  "profile.email": () => t("phone.signIn.email"),
  "profile.avatarUrl": () => t("settings.profile.avatar.choose"),
};

const PATH = "/api/kept-values";
const KEPT: Read<readonly KeptValue[]> = {
  path: PATH,
  due: { on: ["config", "ui-prefs", "contacts", "mailboxes"] },
  answer: (body) => snapshotArrays(body as { kept: KeptValue[] }, "kept").kept,
  alwaysOfThisServer: true,
};

const NONE: readonly KeptValue[] = [];
const useKept = (): readonly KeptValue[] => useRead(KEPT).value ?? NONE;

export function useKeptValuesAhead(): void {
  useRead(KEPT);
}

export interface KeptAnswer {
  busy: boolean;
  problem: string | undefined;
  answer(use: boolean): Promise<void>;
}

export function useKeptAnswer(ids: readonly string[]): KeptAnswer {
  const changes = useChanges(KEPT, "config", t("error.plain.generic"));
  return {
    busy: ids.some(changes.busy),
    problem: ids.map(changes.failed).find(Boolean),
    answer: async (use) => {
      for (const id of ids) {
        const isSaved = await changes.save({
          of: id, path: use ? `${PATH}/${id}/use` : `${PATH}/${id}`, method: use ? "POST" : "DELETE",
          applied: (kept) => kept.filter((one) => one.id !== id),
        });
        if (!isSaved) return;
      }
    },
  };
}

export const useKeptVersions = (of: "contact" | "mailbox" | "key", entry: string) => {
  const same = entry.toLowerCase();
  return useKept().filter((one) => one.of === of && one.entry.toLowerCase() === same);
};

export interface KeptChoice { ids: string[]; label: string; from: string; at: number; value?: string }

export function useKeptChoices(): KeptChoice[] {
  const all = useKept();
  const words = settingWords([]);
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
