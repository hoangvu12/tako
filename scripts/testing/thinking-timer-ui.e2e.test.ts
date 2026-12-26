// The working line is anchored to the server's turn-start stamp, not to when the conversation was last selected: back
// on a turn that has run a while, it says what is happening at once instead of
// starting the turn's opening quiet over. It never counts seconds.
// Needs the pinned agent-browser binary: runs when one resolves (tools
// directory, TAKO_AGENT_BROWSER_PATH or PATH) or TAKO_UI_E2E=1 asks for the
// verified download; otherwise skipped.
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it } from "vite-plus/test";

import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { startUi, UI_E2E_ENABLED, UI_LAUNCH_MS, type LaunchedUi } from "./launched-ui.ts";
import { fixtureApi } from "./preview-fixture.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
if (!UI_E2E_ENABLED) console.log("skipping thinking-timer ui e2e: set TAKO_UI_E2E=1 to install the pinned browser");
const run = UI_E2E_ENABLED ? it : it.skip;

// TAKO_UI_EVIDENCE_DIR keeps the screenshot (CI uploads it); otherwise it is temporary.
const evidenceDir = process.env.TAKO_UI_EVIDENCE_DIR ? resolve(ROOT, process.env.TAKO_UI_EVIDENCE_DIR) : mkdtempSync(join(tmpdir(), "tako-ui-evidence-"));
const ownsEvidenceDir = !process.env.TAKO_UI_EVIDENCE_DIR;

/** In the page: clicks `click` (if given), then waits for the working line to have words, and says how long that took
 * and what the line and its tooltip read. A fresh turn's line is quiet for STATUS_QUIET_MS (1.8 s at least) first. */
const wordsAfter = (click: string | null) => `new Promise((done) => {
  ${click ? `document.querySelector(${JSON.stringify(click)}).click();` : ""}
  const start = performance.now();
  const read = () => {
    const line = document.querySelector('.turn-presence [data-turn-status]');
    const words = line?.textContent?.trim() ?? "";
    if (words || performance.now() - start > 15000) {
      const tip = document.querySelector('.turn-presence [title]')?.getAttribute('title') ?? "";
      done({ ms: Math.round(performance.now() - start), words, tip });
    } else setTimeout(read, 20);
  };
  read();
})`;

async function waitUntil<T>(probe: () => Promise<T>, timeoutMs: number, what: string): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T;
  for (;;) {
    last = await probe();
    if (last) return last;
    if (Date.now() > deadline) throw new Error(`${what} did not happen within ${timeoutMs}ms (last: ${JSON.stringify(last)})`);
    await new Promise((done) => setTimeout(done, 250));
  }
}

describe("the thinking timer stays anchored across a thread switch", () => {
  let launched: LaunchedUi | undefined;

  afterEach(async () => {
    const current = launched;
    launched = undefined;
    if (!current) return;
    try {
      const state = await fixtureApi(current.info.url)("GET", "/api/bots").catch(error => ({ error: String(error) }));
      const snapshot = await current.ui("snapshot").catch(error => ({ error: String(error) }));
      writeFileSync(`${current.info.logPath}.thinking-timer.json`, JSON.stringify({ info: current.info, state, snapshot }, null, 2), { mode: 0o600 });
      console.log("Thinking timer fixture evidence saved.");
    } finally {
      await current.close();
      expect(existsSync(current.info.dataDir)).toBe(false);
    }
  });

  afterAll(async () => {
    if (ownsEvidenceDir) await removeTempDir(evidenceDir);
  });

  run("keeps the working line on the server's turn-start stamp across a re-selection, and never counts seconds", async () => {
    launched = await startUi(["--mode", "hang"]); // the turn never settles; the bot stays busy
    const { info, ui, evaluate } = launched;
    const api = fixtureApi(info.url);
    // The simple sidebar lists bots, not threads: a person leaves Pepper's busy conversation by opening another bot
    // and comes back through Pepper's row, which reopens the same conversation.
    const rowOf = (botId: string) => `[data-sidebar-bot-row="${botId}"]`;
    const selectRow = (botId: string) => evaluate(`document.querySelector('${rowOf(botId)}')?.click(); true`);
    const isCurrent = (botId: string) => evaluate(`Boolean(document.querySelector('${rowOf(botId)}[aria-current="page"]'))`);
    const taskOf = async (threadId: string) =>
      (await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === info.botId).tasks.find((task: any) => task.threadId === threadId);

    const { bots } = await api("GET", "/api/bots");
    const busyThread = bots.find((bot: any) => bot.id === info.botId).threadId;
    const otherBot = bots.find((bot: any) => bot.id !== info.botId && !bot.hidden).id;
    await waitUntil(() => evaluate(`Boolean(document.querySelector('${rowOf(otherBot)}'))`), 10_000, "the other bot's sidebar row to appear");
    await selectRow(info.botId);
    await waitUntil(() => isCurrent(info.botId), 10_000, "Pepper to become current");

    await ui("type", "--name", "Message Pepper", "--text", "hello");
    await ui("press", "--keys", "Enter");
    const sentAt = Date.now();

    const busy = await waitUntil(async () => {
      const task = await taskOf(busyThread);
      return task && task.busy && typeof task.turnStartedAt === "number" ? task : null;
    }, 60_000, "the task to go busy with a turnStartedAt stamp");
    const stamp = busy.turnStartedAt as number;
    expect(stamp).toBeGreaterThanOrEqual(sentAt - 2_000);
    expect(stamp).toBeLessThanOrEqual(Date.now() + 2_000);

    const first = await evaluate(wordsAfter(null)) as { ms: number; words: string; tip: string };
    expect(first.words, "the working line has words").not.toBe("");
    await new Promise((done) => setTimeout(done, Math.max(0, stamp + 10_000 - Date.now())));

    await selectRow(otherBot);
    await waitUntil(() => isCurrent(otherBot), 10_000, "the other bot to become current");
    await new Promise((done) => setTimeout(done, 3_000));
    // A line that restarted at the re-selection would sit through a fresh turn's quiet (1.8 s at least) first.
    const resumed = await evaluate(wordsAfter(rowOf(info.botId))) as { ms: number; words: string; tip: string };
    await waitUntil(() => isCurrent(info.botId), 10_000, "Pepper's busy conversation to become current again");
    expect((await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === info.botId).threadId).toBe(busyThread);
    expect(resumed.words, "the working line has words again").not.toBe("");
    expect(resumed.ms, "words at once on a turn that has run a while").toBeLessThan(1_500);

    expect(await taskOf(busyThread)).toMatchObject({ busy: true, turnStartedAt: stamp });

    mkdirSync(evidenceDir, { recursive: true });
    await ui("screenshot", "--out", join(evidenceDir, "thinking-timer-anchored.png"));
    const logs = await ui("console");
    expect((logs.messages as Array<{ type: string; text: string }>).filter((message) => message.type === "error")).toEqual([]);

    const { close } = launched;
    launched = undefined;
    expect(await close()).toBe(0);
    expect(existsSync(info.dataDir)).toBe(false);
  }, UI_LAUNCH_MS + 120_000);
});
