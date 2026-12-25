import type { ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { ComputerUnavailable } from "../../../packages/shared/computer-use.ts";
import type { WireDevice } from "../../../packages/shared/device-link.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createComputerChoice } from "./computer-choice.ts";

const device = (name: string, platform: string): WireDevice => ({ id: crypto.randomUUID(), name, platform, online: true, alwaysOn: false, self: false });
const studio = device("Studio", "darwin"), attic = device("Attic", "linux");
const unavailable = new Map<string, ComputerUnavailable>([[studio.id, "unsupported"], [attic.id, "no-app"]]);

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "tako-computer-choice-")); });
afterEach(() => removeTempDir(dataDir));

async function ask(method: "GET" | "POST", name?: string) {
  let answer: { status: number; body: any } | undefined;
  await createComputerChoice({
    dataDir, setting: () => undefined, computers: () => [],
    devices: { selfHasDesktop: () => false, list: () => [studio, attic], use: async (id) => ({ unavailable: unavailable.get(id)!, bots: [] }) },
  }).route({
    method, path: "/api/internal/computer/choice", res: {} as ServerResponse,
    json: (_res, status, body) => { answer = { status, body }; },
    botId: "miso", threadId: "chat", readBody: async () => ({ name }), whyNoComputer: () => undefined, hasTools: true, moveNow: async () => "", moveAfterTurn: () => true,
  });
  return answer!;
}

describe("a computer whose desktop bots can't control yet", () => {
  it("is in the bot's list with what does work there, unlike a server without a desktop", async () => {
    const { body } = await ask("GET");
    expect(body.computers).toEqual([expect.objectContaining({
      name: "Studio", system: "macOS",
      state: "bots can't control its desktop yet, only Windows so far; run_command works there for commands and files",
    })]);
  });

  it("can't be picked, and the refusal names what to use instead", async () => {
    expect(await ask("POST", "Studio")).toEqual({ status: 409, body: {
      error: "Bots can't control Studio's desktop yet, only Windows so far, so nothing ran. Commands and files there work: run_command with device \"Studio\".",
    } });
  });
});
