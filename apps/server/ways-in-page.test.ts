import { describe, expect, it } from "vite-plus/test";

import { pageAndPhoneSources } from "./testing/ways-in/page-sources.ts";
import { PHONE_ANSWERS, phoneWays } from "./testing/ways-in/phone.ts";
import { phoneFunctions } from "./testing/ways-in/phone-functions.ts";
import { HOW_TO_ANSWER, NOTHING_WRONG, rollCall } from "./testing/ways-in/roll-call.ts";
import { SAVED_ANSWERS, savedNames, savedWays, unusedNames } from "./testing/ways-in/saved.ts";

describe("choices the page saves", () => {
  it("each has an answer for a bot", () => {
    expect(rollCall("saved", savedWays(), SAVED_ANSWERS), HOW_TO_ANSWER).toEqual(NOTHING_WRONG);
  });

  it("each listed name is one the page still uses", () => {
    expect(unusedNames(savedNames(), pageAndPhoneSources()), "nothing is kept under these names any more: take them out of apps/web/src/lib/saved-names.ts").toEqual([]);
  });

  it("a new choice fails until it is answered, and its answer fails once the choice is gone", () => {
    const added = [...savedWays(), "dusk-new-choice"];
    const answered = { ...SAVED_ANSWERS, "dusk-new-choice": { action: "ui.set" } };
    expect(rollCall("saved", added, SAVED_ANSWERS)).toEqual({ ...NOTHING_WRONG, noAnswer: ["dusk-new-choice"] });
    expect(rollCall("saved", added, answered)).toEqual(NOTHING_WRONG);
    expect(rollCall("saved", savedWays(), answered)).toEqual({ ...NOTHING_WRONG, answerForNothing: ["dusk-new-choice"] });
  });

  it("tells a name in use from one no code has, with and without an id in it", () => {
    const page = { "apps/web/src/a.ts": 'const KEY = "dusk-a";\nconst keyOf = (id: string) => `dusk-b:${id}` as const;', "apps/web/src/lib/saved-names.ts": '"dusk-c": "choice"' };
    expect(unusedNames(["dusk-a", "dusk-b:<id>", "dusk-c", "dusk-d:<id>"], page)).toEqual(["dusk-c", "dusk-d:<id>"]);
  });
});

const PHONE = {
  "apps/mobile/src/native-platform.ts": 'import { setPicker } from "@/lib/picker";\nimport { t } from "@/lib/i18n";',
  "apps/web/src/lib/picker.ts": "export interface Picker { pick(): Promise<File[]> }\nexport function setPicker(next: Picker | null): void {}",
  "apps/web/src/mobile/phone-actions.ts": 'export type PhoneAction = { kind: "reply"; text: string } | { kind: "open" };',
  "apps/web/src/mobile/shortcuts.ts": 'export type ShortcutAction = { kind: "call" | "open" } | { kind: "share" };',
};
const platform = (members: string, more = "") => ({ ...PHONE, "apps/web/src/mobile/platform.ts": `export interface MobilePlatform { ${members} }\n${more}` });

describe("functions the phone app gives its page", () => {
  it("each has an answer for a bot", () => {
    expect(rollCall("phone", phoneWays(), PHONE_ANSWERS), HOW_TO_ANSWER).toEqual(NOTHING_WRONG);
  });

  it("counts nested functions, what a call returns, what is handed over beside the platform, and each kind asked from outside", () => {
    expect(phoneFunctions(platform(
      "native: boolean; share?(text: string): Promise<void>; prefs: { get: (key: string) => Promise<string | null> }; camera?: Camera; onBack(listener: () => void): () => void;",
      "interface Camera { start(): Promise<Session | null> }\ninterface Session { torch?: { set(on: boolean): void } }",
    ))).toEqual([
      "MobilePlatform.share", "MobilePlatform.prefs.get", "MobilePlatform.camera.start", "MobilePlatform.camera.start().torch.set", "MobilePlatform.onBack",
      "Picker.pick",
      "PhoneAction reply", "PhoneAction open", "ShortcutAction call", "ShortcutAction open", "ShortcutAction share",
    ]);
  });

  it("a new function fails until it is answered, and its answer fails once the function is gone", () => {
    const before = phoneFunctions(platform("share(): void;"));
    const after = phoneFunctions(platform("share(): void; lamp: { set(on: boolean): void };"));
    const answers = Object.fromEntries(before.map((way) => [way, { notAPersons: "made up" }]));
    const answered = { ...answers, "MobilePlatform.lamp.set": { action: "lamp.set" } };
    expect(rollCall("phone", after, answers, [])).toEqual({ ...NOTHING_WRONG, noAnswer: ["MobilePlatform.lamp.set"] });
    expect(rollCall("phone", after, answered, [])).toEqual(NOTHING_WRONG);
    expect(rollCall("phone", before, answered, [])).toEqual({ ...NOTHING_WRONG, answerForNothing: ["MobilePlatform.lamp.set"] });
  });

  it("refuses a member it can't see into rather than leaving its functions out", () => {
    expect(() => phoneFunctions(platform("lamp: Lamp;", "type Lamp = { set(on: boolean): void };"))).toThrow("MobilePlatform.lamp");
  });
});
