import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { runControlTako } from "../control-tako.ts";

/** Drives the page behind a handle `control-tako ui launch` printed. */
export function driveUi(handlePath: string) {
  const ui = (verb: string, ...args: string[]) => runControlTako(["ui", verb, "--ui", handlePath, ...args]) as Promise<Record<string, any>>;
  const snapshot = async (): Promise<string> => (await ui("snapshot")).snapshot;
  const poll = async (read: () => Promise<unknown>, expected: unknown, label: string) => {
    const end = Date.now() + 20_000;
    let result;
    do {
      result = await read();
      if (JSON.stringify(result) === JSON.stringify(expected)) return;
      await delay(100);
    } while (Date.now() < end);
    assert.deepEqual(result, expected, label);
  };
  return {
    ui,
    evaluate: async (js: string) => (await ui("eval", "--js", js)).result,
    snapshot,
    poll,
    visible: (text: string) => poll(async () => (await snapshot()).includes(text), true, text),
  };
}
