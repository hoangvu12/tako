import { z } from "zod";

import type { ComputerUnavailable } from "../../../../packages/shared/computer-use.ts";
import type { DesktopApp } from "../../desktop-app.ts";

type Missing = Extract<ComputerUnavailable, "no-app" | "unsupported">;

const begun = z.enum(["go", "busy", "locked", "stopped"]);
const appState = z.object({ unavailable: z.enum(["locked", "unsupported"]).nullable() });

export interface AppCall {
  call: string;
  chat: string;
  turn: string;
  bot: { id: string; name: string; color: string };
  /** The real mouse and keyboard, not only messages to a window. */
  real: boolean;
}

export type ComputerApp = ReturnType<typeof computerApp>;

/** The app on this device shows who uses the computer and lets the person stop it. */
export function computerApp(app: Pick<DesktopApp, "ask" | "offers" | "onComputerUseStopped">) {
  const missing = (): Missing | null => {
    const offers = app.offers("computer-use/begin");
    return offers === null ? "no-app" : offers ? null : "unsupported";
  };

  async function ask<T>(action: string, input: object, answer: z.ZodType<T>): Promise<T> {
    const { body } = await app.ask(`computer-use/${action}`, input);
    if ("error" in body) throw new Error(`This call can't be shown to the person: ${body.error}.`);
    return answer.parse(body.state);
  }

  return {
    async begin(call: AppCall): Promise<z.infer<typeof begun> | Missing> {
      return missing() ?? await ask("begin", call, begun);
    },
    async end(call: string, stays: boolean): Promise<void> {
      await ask("end", { call, stays }, z.unknown());
    },
    async done(chat: string): Promise<void> {
      if (!missing()) await ask("done", { chat }, z.unknown());
    },
    async unavailable(): Promise<z.infer<typeof appState>["unavailable"] | Missing> {
      return missing() ?? (await ask("state", {}, appState)).unavailable;
    },
    onStopped: app.onComputerUseStopped,
  };
}
