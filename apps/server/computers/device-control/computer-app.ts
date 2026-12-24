import { z } from "zod";

import { COMPUTER_STOPS, type ComputerUnavailable } from "../../../../packages/shared/computer-use.ts";
import type { DesktopApp } from "../../desktop-app.ts";

type Missing = Extract<ComputerUnavailable, "no-app" | "unsupported">;

const begun = z.union([z.enum(["go", "busy", "locked", "own-window"]), z.strictObject({ stopped: z.enum(COMPUTER_STOPS) })]);
const ended = z.enum(["ended", "own-window", "stopped"]);
const appState = z.object({ unavailable: z.enum(["locked", "unsupported"]).nullable() });
const smallPicture = z.object({ jpeg: z.string() });
const defaultBrowser = z.object({ program: z.string().nullable() });

export type InputTarget = `w-${string}` | `p-${number}`;

export interface AppCall {
  call: string;
  chat: string;
  turn: string;
  bot: { id: string; name: string; color: string };
  /** The real mouse and keyboard, not only messages to a window. */
  real: boolean;
  targets: InputTarget[];
}

export type ComputerApp = ReturnType<typeof computerApp>;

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
    async end(call: string, stays: boolean): Promise<z.infer<typeof ended>> {
      return ask("end", { call, stays }, ended);
    },
    async done(chat: string): Promise<void> {
      if (!missing()) await ask("done", { chat }, z.unknown());
    },
    async unavailable(): Promise<z.infer<typeof appState>["unavailable"] | Missing> {
      return missing() ?? (await ask("state", {}, appState)).unavailable;
    },
    /** A PNG or JPEG in base64, as a JPEG of the size the chat's card shows. */
    async smallPicture(picture: string): Promise<string> {
      return (await ask("small-picture", { picture }, smallPicture)).jpeg;
    },
    /** The program Windows opens links with. */
    async defaultBrowser(): Promise<string | null> {
      return missing() ? null : (await ask("default-browser", {}, defaultBrowser)).program;
    },
    onStopped: app.onComputerUseStopped,
  };
}
