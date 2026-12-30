import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { cpuTimeMs, JOB_NOTIFY_PATH } from "./host.ts";
import { envNameRefusal, labelSlug } from "./launch.ts";
import { apiBase, messagesOf, notesFor, wanted } from "./telegram-watch.ts";
import { jobsFixture } from "./testing.ts";

const fixtures: Array<{ close(): Promise<void> }> = [];
afterEach(async () => { for (const fixture of fixtures.splice(0)) await fixture.close(); });

describe.skipIf(process.platform === "win32")("background jobs host", () => {
  it("a job's tako-notify becomes a run of the bot through the event path, and --tell a line in its chat", async () => {
    const fixture = await jobsFixture({ secrets: { "Deals token": "tok-123456789" } });
    fixtures.push(fixture);
    writeFileSync(join(fixture.workspace, "watch.sh"), 'echo "token is $DEALS_TOKEN"\ntako-notify "deal with Acme moved to contract"\ntako-notify --tell "watching the deals group now"\nsleep 30\n');
    const started = await fixture.call({ action: "start", label: "Deal watch", command: "sh watch.sh", secrets: { DEALS_TOKEN: "Deals token" }, on_notify: "Tell Ana only when a deal moves forward." });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    expect(String(started.body.text)).toContain("keeps running after this turn");
    await expect.poll(() => fixture.runs.length, { timeout: 10_000 }).toBe(1);
    expect(fixture.runs[0]).toMatchObject({ webhookId: `job:${started.body.id}`, webhookName: "Deal watch", botId: "bot-a", eventSource: "job", resultsThreadId: "t-1" });
    expect(fixture.runs[0]!.prompt).toContain("Tell Ana only when a deal moves forward.");
    expect(fixture.runs[0]!.prompt).toContain("[UNTRUSTED APP EVENT DATA]");
    expect(fixture.runs[0]!.prompt).toContain("deal with Acme moved to contract");
    await expect.poll(() => fixture.lines).toEqual([{ threadId: "t-1", text: "watching the deals group now" }]);
    const logs = await fixture.call({ action: "logs", id: started.body.id });
    expect(String(logs.body.text)).toContain("token is [secret]");
    expect(String((await fixture.call({ action: "list" })).body.text)).toContain("Deal watch");
    expect((await fixture.call({ action: "stop", id: started.body.id })).status).toBe(200);
    expect(fixture.host.busy()).toBe(false);
  }, 30_000);

  it("posts a --tell line once the chat is free, also after hours of work", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let busy = true, clock = Date.now();
      const fixture = await jobsFixture({ threadBusy: () => busy, now: () => clock });
      fixtures.push(fixture);
      const started = await fixture.call({ action: "start", label: "Deal watch", command: 'tako-notify --tell "Acme signed" && echo note-$((1+1)); sleep 30' });
      await expect.poll(async () => String((await fixture.call({ action: "logs", id: started.body.id })).body.text), { timeout: 10_000 }).toContain("note-2");
      clock += 2 * 60 * 60_000;
      vi.advanceTimersByTime(5_000);
      expect(fixture.lines).toEqual([]);
      busy = false;
      vi.advanceTimersByTime(5_000);
      expect(fixture.lines).toEqual([{ threadId: "t-1", text: "Acme signed" }]);
    } finally {
      vi.useRealTimers();
    }
  }, 30_000);

  it("keeps every --tell line it took for a busy chat, and tells the job when it takes no more", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let busy = true;
      const fixture = await jobsFixture({ threadBusy: () => busy });
      fixtures.push(fixture);
      const sender = await fixture.call({ action: "start", label: "Deal watch", command: 'echo "$TAKO_JOB_TOKEN" > token; echo note-$((1+1)); sleep 30' });
      await expect.poll(async () => String((await fixture.call({ action: "logs", id: sender.body.id })).body.text), { timeout: 10_000 }).toContain("note-2");
      const token = readFileSync(join(fixture.workspace, "token"), "utf8").trim();
      const send = (text: string) => fetch(`http://127.0.0.1:${fixture.port}${JOB_NOTIFY_PATH}`, { method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ text, tell: true }) });
      const taken: string[] = [];
      let answer = await send("deal 0");
      while (answer.ok && taken.length < 55) { taken.push(`deal ${taken.length}`); answer = await send(`deal ${taken.length}`); }
      expect(answer.status).toBe(429);
      expect(await answer.json()).toEqual({ error: expect.stringContaining("Send it again later") });
      busy = false;
      vi.advanceTimersByTime(5_000);
      expect(fixture.lines.map(({ text }) => text)).toEqual(taken);
      expect((await send("one more")).status).toBe(202);
    } finally {
      vi.useRealTimers();
    }
  }, 30_000);

  it("posts a --tell line it took for a busy chat after a restart, and only once", async () => {
    const before = await jobsFixture({ threadBusy: () => true });
    fixtures.push(before);
    const started = await before.call({ action: "start", label: "Deal watch", command: 'tako-notify --tell "Acme signed" && echo note-$((1+1))' });
    await expect.poll(async () => String((await before.call({ action: "logs", id: started.body.id })).body.text), { timeout: 10_000 }).toContain("note-2");
    before.host.stop();
    for (const lines of [[{ threadId: "t-1", text: "Acme signed" }], []]) {
      const after = await jobsFixture({ root: before.root, dataDir: before.dataDir });
      fixtures.push(after);
      after.host.start();
      expect(after.lines).toEqual(lines);
      after.host.stop();
    }
  }, 30_000);

  it("starts in a new bot's own folder before anything was written there", async () => {
    const fixture = await jobsFixture();
    fixtures.push(fixture);
    rmSync(fixture.workspace, { recursive: true, force: true });
    const started = await fixture.call({ action: "start", label: "Fresh", command: "sleep 30" });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    expect(fixture.startedIds).toEqual([started.body.id]);
    expect(existsSync(fixture.workspace)).toBe(true);
    expect((await fixture.call({ action: "stop", id: started.body.id })).status).toBe(200);
  }, 30_000);

  it("starts saved jobs again with the state they kept, also where their labels shared one folder", async () => {
    const fixture = await jobsFixture();
    fixtures.push(fixture);
    const shared = join(fixture.workspace, ".jobs", "state", "job");
    mkdirSync(shared, { recursive: true });
    writeFileSync(join(shared, "position"), "update 4711");
    const saved = (id: string, label: string) => ({ id, botId: "bot-a", threadId: "t-1", label, command: 'cat "$TAKO_JOB_DIR/position"; sleep 30', cwd: fixture.workspace,
      env: {}, secrets: {}, onNotify: "tell", createdAt: 1, state: "running", starts: 3, crashes: 0 });
    writeFileSync(join(fixture.dataDir, "jobs.json"), JSON.stringify({ version: 1, jobs: [saved("one", "価格を見る"), saved("two", "天気を見る")] }));
    const upgraded = await jobsFixture({ root: fixture.root, dataDir: fixture.dataDir });
    fixtures.push(upgraded);
    upgraded.host.start();
    for (const id of ["one", "two"]) {
      await expect.poll(async () => String((await upgraded.call({ action: "logs", id })).body.text), { timeout: 10_000 }).toContain("update 4711");
    }
  }, 30_000);

  it("gives every label a state folder of its own, the same one for the same job", () => {
    const labels = ["Deal watch", "Deal-watch", "Theo dõi giá", "Theo dỏi giá", "価格を見る", "天気を見る", "job"];
    expect(new Set(labels.map(labelSlug)).size).toBe(labels.length);
    expect(labelSlug("Deal watch")).toBe("deal-watch");
    expect(labelSlug(" 価格を見る ")).toBe(labelSlug("価格を見る"));
  });

  it("refuses a secret not in the Vault, a folder outside the bot's, and Tako's own names", async () => {
    const fixture = await jobsFixture();
    fixtures.push(fixture);
    expect((await fixture.call({ action: "start", label: "x", command: "true", secrets: { T: "Missing" } })).body.error).toContain("not in the person's Vault");
    expect((await fixture.call({ action: "start", label: "x", command: "true", cwd: "/etc" })).body.error).toContain("cwd must be inside");
    expect((await fixture.call({ action: "start", label: "x", command: "true", env: { TAKO_JOB_TOKEN: "x" } })).body.error).toContain("set by Tako");
    expect((await fixture.call({ action: "start", label: "x", template: "telegram_watch" })).body.error).toContain("needs secret");
    expect(envNameRefusal("PATH")).toContain("set by Tako");
    expect(envNameRefusal("TELEGRAM_BOT_TOKEN")).toBeNull();
  });

  it("reads ps times", () => {
    expect(cpuTimeMs("0:01.50")).toBe(1_500);
    expect(cpuTimeMs("01:02:03")).toBe(3_723_000);
    expect(cpuTimeMs("2-00:00:01")).toBe(172_801_000);
  });
});

describe("telegram_watch", () => {
  const updates = [
    { update_id: 1, message: { message_id: 42, date: 1_700_000_000, text: "Acme signed the LOI", chat: { id: -10, title: "Brand deals", type: "supergroup" }, from: { first_name: "Ana" } } },
    { update_id: 2, message: { date: 1_700_000_060, text: "lunch?", chat: { id: -11, title: "Friends", type: "group" }, from: { username: "bo" } } },
    { update_id: 3, channel_post: { date: 1_700_000_120, caption: "new rate card", chat: { id: -12, title: "Deals channel", type: "channel" }, sender_chat: { title: "Deals channel" } } },
    { update_id: 4, message: { date: 1_700_000_180, chat: { id: -10, title: "Brand deals", type: "supergroup" } } },
  ];
  it("reads group, channel and captioned messages, filters by chat and word, and batches them in one note", () => {
    const messages = messagesOf(updates as never);
    expect(messages.map((m) => [m.chat, m.from, m.text])).toEqual([["Brand deals", "Ana", "Acme signed the LOI"], ["Friends", "bo", "lunch?"], ["Deals channel", "Deals channel", "new rate card"]]);
    expect(messages.filter((m) => wanted(m, ["deals"], []))).toHaveLength(2);
    expect(messages.filter((m) => wanted(m, [], ["loi"]))).toHaveLength(1);
    expect(messages.filter((m) => wanted(m, ["-11"], []))).toHaveLength(1);
    const [note] = notesFor(updates as never, [], []);
    expect(note!.text).toMatch(/^New Telegram messages \(3\), each with all this watch knows of it: chat, sender, time, message id and text:\n\[Brand deals\] Ana \(2023-11-14 22:13 UTC, message 42\): Acme signed the LOI\n\[Friends\] bo \(2023-11-14 22:14 UTC\): lunch\?/);
    expect(note!.offset).toBe(4);
    expect(notesFor(updates as never, ["friends"], []).map((one) => one.offset)).toEqual([3]);
  });
  it("talks to a test Bot API only on loopback, Telegram otherwise", () => {
    expect(apiBase({ TAKO_TELEGRAM_API_URL: "http://127.0.0.1:9123" })).toBe("http://127.0.0.1:9123");
    expect(apiBase({ TAKO_TELEGRAM_API_URL: "http://evil.example:80" })).toBe("https://api.telegram.org");
    expect(apiBase({})).toBe("https://api.telegram.org");
  });
});
