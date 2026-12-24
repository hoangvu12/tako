import { SAVED_NAMES, type SavedChoice } from "../../../web/src/lib/saved-names.ts";
import { SYNCED_UI_PREFS } from "../../../../packages/shared/synced-prefs.ts";
import type { Answer } from "../../../../packages/shared/ways-in.ts";
import { fieldsIn } from "./read-types.ts";
import type { Sources } from "./page-sources.ts";

const SEVERAL_CHOICES = [
  { name: "duskbot.rightSide.v1", file: "apps/web/src/state/right-side.ts", type: "RightSide" },
  { name: "duskbot.voiceCall.v1", file: "apps/web/src/lib/voice-call/prefs.ts", type: "CallPrefs" },
  { name: "duskbot.voicePrefs.v1:<id>", file: "apps/web/src/components/bot-panel/voice-prefs.ts", type: "VoicePrefs" },
  { name: "duskbot.voice-input.v1", file: "apps/web/src/lib/voice-input/prefs.ts", type: "VoicePrefs" },
  { name: "duskbot.remote-voice.v1", file: "apps/web/src/lib/local-voice.ts", type: "Preferences" },
] as const satisfies readonly { name: SavedChoice; file: string; type: string }[];

export const savedNames = (): string[] => Object.keys(SAVED_NAMES);
export const savedWays = (): string[] => [...savedNames(), ...SEVERAL_CHOICES.flatMap(({ name, file, type }) => fieldsIn(file, type).map((field) => `${name}: ${field}`))];

const CHOICES: Partial<Record<SavedChoice, Answer>> = {
  ...Object.fromEntries(SYNCED_UI_PREFS.map((name) => [name, { action: "ui.set" }])),
  "dusk.mobile.connections.v1": { person: { place: "workspaces" }, why: "linking the phone to a place is a sign-in done on the phone" },
  "voice.<id>": { person: { place: "voice-engine" }, why: "the key of a voice company, which never leaves the phone's keychain" },
};

export const SAVED_ANSWERS: Readonly<Record<string, Answer>> = {
  ...Object.fromEntries(Object.entries(SAVED_NAMES).flatMap(([name, kept]) => (kept === "the person's choice" ? [] : [[name, { notAPersons: kept.own }]]))),
  ...CHOICES,
  ...Object.fromEntries(SEVERAL_CHOICES.map(({ name }) => [name, { notAPersons: "holds several choices; each has its own line" }])),
  "duskbot.rightSide.v1: appFront": { notAPersons: "which tab was in front, to open there again" },
  "duskbot.rightSide.v1: openedLast": { notAPersons: "which side opened last, to know which one gives way" },
  "duskbot.voice-input.v1: at": { notAPersons: "when the choices last changed" },
  "duskbot.voice-input.v1: firstRunSeen": { notAPersons: "a note already seen" },
};

export function unusedNames(names: readonly string[], sources: Sources): string[] {
  const text = Object.entries(sources).filter(([file]) => !file.endsWith("/saved-names.ts")).map(([, code]) => code).join("\n");
  return names.filter((name) => {
    const [start, id] = name.split("<id>");
    return id === undefined ? !['"', "'", "`"].some((quote) => text.includes(quote + name + quote)) : !text.includes(`\`${start}\${`);
  });
}
