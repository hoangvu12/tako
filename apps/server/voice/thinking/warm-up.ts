import { KEEP_QUIET } from "../job-tools.ts";
import type { ThinkerLine } from "./contract.ts";

const WARM_UP = `The call is about to start. Call the function ${KEEP_QUIET.name} once now, then answer only: ok`;
const NOT_YET = "Nothing was done: the call has not started yet. Answer only: ok";
const TRIES = 2;

export class UsesNoFunctions extends Error {}

export async function warmUp(line: ThinkerLine, signal: AbortSignal): Promise<void> {
  for (let tries = 0; tries < TRIES; tries += 1) {
    let hasCalled = false;
    await line.reply(WARM_UP, (event) => {
      if (event.type !== "tool") return;
      hasCalled = true;
      event.answer(NOT_YET);
    }, signal);
    if (hasCalled) return;
  }
  throw new UsesNoFunctions("This model did not call a function when asked to, so it could not hand over work or hang up. Pick another model for calls.");
}
