import { SAVED_NAMES, type SavedChoice } from "../../../web/src/lib/saved-names.ts";
import { SYNCED_UI_PREFS } from "../../../../packages/shared/synced-prefs.ts";
import type { Answer } from "../../../../packages/shared/ways-in.ts";
import type { Sources } from "./page-sources.ts";

export const savedWays = (): string[] => Object.keys(SAVED_NAMES);

const CHOICES: Partial<Record<SavedChoice, Answer>> = {
  ...Object.fromEntries(SYNCED_UI_PREFS.map((name) => [name, { action: "ui.set" }])),
  "dusk.mobile.connections.v1": { person: { place: "workspaces" }, why: "linking the phone to a place is a sign-in done on the phone" },
  "voice.<id>": { person: { place: "voice-engine" }, why: "the key of a voice company, which never leaves the phone's keychain" },
};

export const SAVED_ANSWERS: Readonly<Record<string, Answer>> = {
  ...Object.fromEntries(Object.entries(SAVED_NAMES).flatMap(([name, kept]) => (kept === "choice" ? [] : [[name, { notAPersons: kept.own }]]))),
  ...CHOICES,
};

/** Listed names no code keeps anything under: take them out of the list. */
export function unusedNames(names: readonly string[], sources: Sources): string[] {
  const text = Object.entries(sources).filter(([file]) => !file.endsWith("/saved-names.ts")).map(([, code]) => code).join("\n");
  return names.filter((name) => {
    const [start, id] = name.split("<id>");
    return id === undefined ? !['"', "'", "`"].some((quote) => text.includes(quote + name + quote)) : !text.includes(`\`${start}\${`);
  });
}
