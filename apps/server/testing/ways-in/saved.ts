import { SAVED_NAMES, type SavedChoice } from "../../../web/src/lib/saved-names.ts";
import { SYNCED_UI_PREFS } from "../../../../packages/shared/synced-prefs.ts";
import type { Answer, DoneIn } from "../../../../packages/shared/ways-in.ts";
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

const fromPerson = (doneIn: DoneIn, why: string, names: readonly string[]): Record<string, Answer> => Object.fromEntries(names.map((name) => [name, { person: doneIn, why }]));

const VOICE = "voice settings are the person's to choose";
const LAYOUT = "the person's own layout";

const PERSONS: Readonly<Record<string, Answer>> = {
  ...fromPerson({ place: "voice-engine" }, VOICE, [...["compatBaseUrl", "engine", "models", "realtime", "whisperCpp"].map((field) => `duskbot.voice-input.v1: ${field}`), "duskbot.remote-voice.v1: provider", "duskbot.remote-voice.v1: voices"]),
  ...fromPerson({ place: "voice-language" }, VOICE, ["duskbot.voice-input.v1: language"]),
  ...fromPerson({ place: "voice-cleanup" }, VOICE, ["duskbot.voice-input.v1: cleanup"]),
  ...fromPerson({ spot: "call-bar" }, VOICE, ["duskbot.voiceCall.v1: speed", "duskbot.voiceCall.v1: transcript", "duskbot.voiceCall.v1: voices"]),
  ...fromPerson({ spot: "bot-voice" }, VOICE, ["duskbot.voicePrefs.v1:<id>: language", "duskbot.voicePrefs.v1:<id>: speed"]),
  ...fromPerson({ spot: "panel-edge" }, LAYOUT, ["dusk-composer-height", "duskbot.sidebarWidth", "duskbot.sidebarWidth.simple", "duskbot.rightSide.v1: draggedWidth"]),
  ...fromPerson({ spot: "right-side-tabs" }, LAYOUT, ["duskbot.rightSide.v1: appTabs", "duskbot.rightSide.v1: chats"]),
  ...fromPerson({ spot: "sidebar" }, LAYOUT, ["duskbot.pinnedCircleOrder.v1", "duskbot.sidebarArchivedOpen"]),
  ...fromPerson({ place: "bot-order" }, LAYOUT, ["duskbot.sidebarBotOrder"]),
  ...fromPerson({ place: "needs-you-on-top" }, LAYOUT, ["duskbot.sidebarNeedsYou"]),
  ...fromPerson({ place: "usage-display" }, "how the person likes to read it", ["dusk-usage-display"]),
  ...fromPerson({ place: "developer" }, "a meter for the person's own screen", ["duskbot.frameMeter"]),
  ...fromPerson({ place: "workspaces" }, "which server the phone in the person's hand shows", ["dusk.mobile.active.v1"]),
  ...fromPerson({ spot: "phone-settings" }, "how the phone in the person's hand looks and feels", ["dusk.mobile.haptics", "dusk.mobile.textSize"]),
  ...fromPerson({ spot: "phone-notifications" }, "what the phone's lock screen shows", ["dusk.mobile.liveActivity"]),
  ...fromPerson({ spot: "phone-home" }, LAYOUT, ["dusk.mobile.home.collapsedFolders"]),
};

const CHOICES: Partial<Record<SavedChoice, Answer>> = {
  ...Object.fromEntries(SYNCED_UI_PREFS.map((name) => [name, { action: "ui.set" }])),
  "dusk.mobile.connections.v1": { person: { place: "workspaces" }, why: "linking the phone to a place is a sign-in done on the phone" },
  "voice.<id>": { person: { place: "voice-engine" }, why: "the key of a voice company, which never leaves the phone's keychain" },
};

export const SAVED_ANSWERS: Readonly<Record<string, Answer>> = {
  ...Object.fromEntries(Object.entries(SAVED_NAMES).flatMap(([name, kept]) => (kept === "the person's choice" ? [] : [[name, { notAPersons: kept.own }]]))),
  ...CHOICES,
  ...PERSONS,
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
