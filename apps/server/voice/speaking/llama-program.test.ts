import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { KOKORO } from "../../local-voice/shelf.ts";
import { startLlama } from "./llama-program.ts";
import { createPipedVoice } from "./piped-voice.ts";
import { createRunsOn, type SavedRunsOn } from "./runs-on.ts";

const SOUND = "sixteen bit sound", LISTS_NO_CARDS = `#!${process.execPath}
const given = process.argv.slice(2);
if (given.includes("--list-devices")) process.kill(process.pid, "SIGSEGV");
else require("node:http").createServer((request, response) => {
  request.resume().on("end", () => response.end(request.url === "/tts" ? given[given.indexOf("-dev") + 1] + "${SOUND}" : ""));
}).listen(Number(given[given.indexOf("--port") + 1]), "127.0.0.1");
`;

describe.skipIf(process.platform === "win32")("Reverb's program on a computer whose graphics driver is broken", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "tako-llama-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("speaks on the processor and says the card did not start", async () => {
    const program = path.join(dir, "llama-server.cjs");
    writeFileSync(program, LISTS_NO_CARDS, { mode: 0o755 });
    let saved: SavedRunsOn = {};
    const runsOn = createRunsOn({ saved: { read: () => saved, write: (next) => { saved = next; } }, changed: () => {}, pickedGpuFailed: () => {} });
    const voice = createPipedVoice({ model: KOKORO, voiceList: "kokoro", voices: async () => [], own: { language: async () => undefined, find: async () => undefined }, runsOn, shelf: { bytesLeft: () => 0 }, log: () => {}, start: (on) => startLlama({ program, model: "", sound: "", on, log: () => {} }), toSay: async (part) => [part] });
    try {
      const pieces: Uint8Array[] = [];
      for await (const piece of voice.speak({ key: "", voice: "", speed: 1, language: "en", text: "Hello.", before: "" }, AbortSignal.timeout(20_000))) pieces.push(piece);
      expect(Buffer.concat(pieces).toString()).toBe(`none${SOUND}`);
      expect(runsOn.state()).toMatchObject({ choice: "open", now: "cpu", gpuFailed: "did-not-start" });
    } finally {
      await voice.stop();
    }
  });
});
