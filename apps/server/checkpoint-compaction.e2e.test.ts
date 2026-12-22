import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";

const POLL = { timeout: 30_000 };

it("a summary compaction holds its chat: a second is refused, Stop ends it, a retry right after is stopped by the next Stop, and a message sent during one is answered after its checkpoint", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dusk-checkpoint-compaction-"));
  const release = join(scratch, "release"), textLog = join(scratch, "text.jsonl");
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TEXT_HOLD: release, FAKE_CLAUDE_TEXT_LOG: textLog }, undefined, undefined, undefined, undefined, ["cline"]);
  try {
    const { url, dataDir } = fixture.info;
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const cli = (...args: string[]) => runControlDusk([...args, "--url", url]) as Promise<any>;
    const { bot } = await cli("new-bot", "--name", "Checkpoint probe");
    const thread = bot.activeTaskId as string;
    const cline = (await cli("models")).instances.find((one: any) => one.instanceId === "cline");
    expect((await call("PATCH", `/api/bots/${bot.id}/tasks/${thread}`, { modelSelection: { instanceId: "cline", model: cline.models.options[0].id }, requireAvailableModel: true, updateBotDefault: true })).status).toBe(200);
    const config = join(dataDir, "config.json");
    writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), helper: { instanceId: "claude" } }));
    expect((await call("PATCH", "/api/config", { language: "en" })).status).toBe(200);
    const settled = async () => expect((await cli("wait", "--bot", bot.id, "--task", thread, "--timeout", "60")).status).toBe("settled");
    for (const text of ["FIRST pick the Utrecht depot", "SECOND count its orders", "THIRD list the refunds"]) {
      await cli("send", "--bot", bot.id, "--task", thread, "--text", text);
      await settled();
    }
    const summaryCalls = () => existsSync(textLog) ? readFileSync(textLog, "utf8").split("\n").filter((line) => line.includes("context checkpoint")).length : 0;
    const compact = () => call("POST", `/api/bots/${bot.id}/compact`, { threadId: thread });
    const compacting = () => {
      const answer: { now?: Awaited<ReturnType<typeof call>> } = {};
      compact().then((one) => { answer.now = one; }, () => {});
      return () => answer.now;
    };
    const stop = () => call("POST", `/api/bots/${bot.id}/interrupt`, { threadId: thread });
    const busy = { status: 409, body: expect.objectContaining({ code: "thread_busy" }) };
    const stopped = { status: 409, body: expect.objectContaining({ code: "nothing_to_compact" }) };
    const answeredWhileItsSummaryIsHeld = { timeout: 10_000 };

    const first = compacting();
    await expect.poll(summaryCalls, POLL).toBe(1);
    expect(await compact()).toEqual(busy);
    expect((await stop()).status).toBe(200);
    const retry = compacting();
    await expect.poll(first, answeredWhileItsSummaryIsHeld).toEqual(stopped);
    await expect.poll(summaryCalls, POLL).toBe(2);
    expect(await compact()).toEqual(busy);
    expect((await stop()).status).toBe(200);
    await expect.poll(retry, answeredWhileItsSummaryIsHeld).toEqual(stopped);

    const last = compact();
    await expect.poll(summaryCalls, POLL).toBe(3);
    expect((await call("POST", `/api/bots/${bot.id}/messages`, { threadId: thread, text: "FOURTH sum them", followUp: "queue" })).body).toMatchObject({ ok: true, queued: true });
    writeFileSync(release, "");
    expect(await last).toEqual({ status: 200, body: { ok: true, threadId: thread, how: "checkpoint" } });
    await settled();
    const rows = (await call("GET", `/api/threads/${thread}/messages?limit=200`)).body.messages as any[];
    expect(rows.filter((m) => m.kind === "compaction")).toHaveLength(1);
    const checkpoint = rows.findIndex((m) => m.kind === "compaction"), asked = rows.findIndex((m) => m.role === "user" && m.text === "FOURTH sum them");
    expect(asked).toBeGreaterThan(checkpoint);
    expect(rows.slice(asked).some((m) => m.role === "bot" && m.kind === "text")).toBe(true);
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 120_000);
