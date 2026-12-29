import { mkdtempSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { DeviceMovePlan } from "../../packages/shared/device-move.ts";
import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { setMode } from "./testing/permission-mode.ts";
import { alwaysAllowBotsOn } from "./testing/your-computer.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "tako-move-keeps-"));
const OWN_ONLY = { [OWN_ONLY_HEADER]: "1" };
const POLL = { timeout: 60_000, interval: 250 };

let linked: LinkedServers;
let laptopC: LinkedServer;
let desktopF: LinkedServer;

const capProbeBots = new Map<LinkedServer, string>();
type Bot = { id: string; threadId: string };

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function ok(server: LinkedServer, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<any> {
  const answer = await api(server, method, path, body, headers);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}

const made = async (name: string): Promise<Bot> => (await ok(laptopC, "POST", "/api/bots", { name })).bot;
const recordOn = async (server: LinkedServer, bot: Bot) => ((await ok(server, "GET", "/api/bots?messages=0", undefined, OWN_ONLY)).bots as any[]).find((one) => one.id === bot.id);
const waitsOn = async (server: LinkedServer, bot: Bot) => ((await ok(server, "GET", "/api/waits", undefined, OWN_ONLY)).waits as any[]).filter((wait) => wait.botId === bot.id);
const cardOf = async (server: LinkedServer, bot: Bot, label: string) =>
  ((await ok(server, "GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, OWN_ONLY)).messages as any[]).find((message) => message.card?.waitRequest?.label === label)?.card;
const moveOf = async (server: LinkedServer, bot: Bot) => (await ok(server, "GET", `/api/device-moves/${bot.id}`)).move;

type Step = { tool: string; arguments: object; delayMs?: number; expectError?: true; anyOutcome?: true };
async function says(server: LinkedServer, bot: Bot, text: string, steps: Step[]): Promise<void> {
  writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [{ key: text, match: [text], steps, reply: "Done." }] } }));
  await ok(server, "POST", `/api/bots/${bot.id}/messages`, { text });
}
const idle = (server: LinkedServer, bot: Bot) => expect.poll(async () => (await recordOn(server, bot)).busy, POLL).toBe(false);

const capsOn = (server: LinkedServer) => ok(server, "PUT", "/api/usage/caps", { kind: "bot", id: capProbeBots.get(server), usd: null }, OWN_ONLY);

async function kept(server: LinkedServer, bot: Bot) {
  const { limitMode, readsOtherChats, peers } = await recordOn(server, bot);
  const { bots: picks } = await ok(server, "GET", "/api/connectors/account-choices", undefined, OWN_ONLY);
  const tasks = ((await ok(server, "GET", "/api/tracked-tasks", undefined, OWN_ONLY)).tasks as any[]).filter((task) => task.botId === bot.id);
  return {
    record: { limitMode, readsOtherChats, peers },
    accounts: picks[bot.id],
    cap: (await capsOn(server)).bots[bot.id],
    waits: (await waitsOn(server, bot)).filter((wait) => wait.label !== "the export"),
    tasks: tasks.map(({ key, title, status }) => ({ key, title, status })),
  };
}

async function moved(bot: Bot, from: LinkedServer, to: LinkedServer, confirm?: string): Promise<void> {
  await ok(from, "POST", `/api/device-moves/${bot.id}`, { deviceId: to.id, confirm });
  await expect.poll(async () => await moveOf(from, bot), POLL).toEqual({ state: "moved", device: { id: to.id, name: to.host } });
}

beforeAll(async () => {
  linked = await launchLinkedServers(["laptop-c", "desktop-f"], { scripted: true, wires: true });
  await alwaysAllowBotsOn(linked.servers);
  [laptopC, desktopF] = linked.servers as [LinkedServer, LinkedServer];
  for (const server of linked.servers) capProbeBots.set(server, (await ok(server, "POST", "/api/bots", { name: "Cap probe" })).bot.id);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  rmSync(scratch, { recursive: true, force: true });
}, 60_000);

describe.skipIf(process.platform === "win32")("what a bot keeps when it moves", () => {
  it("names what stays before anything changes, then carries the rest there and back", async () => {
    const [bot, friend] = [await made("Kestrel"), await made("Finch")];
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { limitMode: "ask", readsOtherChats: false, peers: [friend.id], acknowledgePeerScope: true });
    await ok(laptopC, "PUT", "/api/connectors/gmail/account-choice", { accountId: "ca_work", botId: bot.id });
    await ok(laptopC, "PUT", "/api/usage/caps", { kind: "bot", id: bot.id, usd: 7 });
    await says(laptopC, bot, "Set things up.", [
      { tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600, follow_up: "Say it is lunch." } },
      { tool: "wait_until", arguments: { label: "the export", kind: "file_exists", path: join(scratch, "export.csv"), follow_up: "Send it." } },
      { tool: "create_tracked_tasks", arguments: { tasks: [{ title: "Order seeds", body: "Tomatoes and beans" }] } },
    ]);
    await expect.poll(async () => (await kept(laptopC, bot)).tasks.length, { ...POLL, timeout: 20_000 }).toBe(1);
    await idle(laptopC, bot);
    const { webhook } = await ok(laptopC, "POST", "/api/webhooks", { name: "Sales form", prompt: "Read it.", botId: bot.id });
    const before = await kept(laptopC, bot);
    expect(before).toMatchObject({ record: { limitMode: "ask", readsOtherChats: false, peers: [friend.id] }, accounts: { gmail: "ca_work" }, cap: 7, waits: [{ label: "lunch" }], tasks: [{ title: "Order seeds" }] });

    const asked = await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id });
    expect(asked).toMatchObject({ status: 409, body: { staysBehind: [{ kind: "webhook", names: ["Sales form"] }, { kind: "wait", names: ["the export"] }] } });
    expect(await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`)).toEqual({ staysBehind: asked.body.staysBehind, confirm: asked.body.confirm });
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { cwd: scratch });
    const again = await api(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id, confirm: asked.body.confirm });
    expect(again.status).toBe(409);
    expect((again.body as DeviceMovePlan).staysBehind).toEqual([...asked.body.staysBehind, { kind: "folder", names: [scratch] }]);
    expect(await moveOf(laptopC, bot)).toBeNull();
    expect((await waitsOn(laptopC, bot)).map((wait) => wait.label).sort()).toEqual(["lunch", "the export"]);
    expect(await recordOn(desktopF, bot)).toBeUndefined();

    await moved(bot, laptopC, desktopF, again.body.confirm);
    expect(await kept(desktopF, bot)).toEqual(before);
    expect(await waitsOn(desktopF, bot)).toMatchObject([{ label: "lunch" }]);
    expect((await cardOf(desktopF, bot, "the export")).waitRequest).toMatchObject({ settled: "cancelled" });
    expect((await cardOf(desktopF, bot, "lunch")).waitRequest.settled).toBeUndefined();
    expect(await waitsOn(laptopC, bot)).toEqual([]);
    expect((await ok(laptopC, "GET", "/api/connectors/account-choices", undefined, OWN_ONLY)).bots).toEqual({});
    const hook = async () => ((await ok(laptopC, "GET", "/api/webhooks", undefined, OWN_ONLY)).webhooks as any[]).find((one) => one.id === webhook.id)?.enabled;
    expect(await hook()).toBe(false);

    const back = await ok(desktopF, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${laptopC.id}`);
    expect(back.staysBehind).toEqual([]);
    await moved(bot, desktopF, laptopC);
    expect(await kept(laptopC, bot)).toEqual(before);
    expect(await waitsOn(desktopF, bot)).toEqual([]);
    expect(await hook()).toBe(true);
  }, 240_000);

  it("an archived bot's routine and webhook run again once it is unarchived, each on the device it lives on", async () => {
    const bot = await made("Wren");
    const { routine } = await ok(laptopC, "POST", "/api/routines", { name: "Rounds", prompt: "Do the rounds.", target: "bot", botId: bot.id, runOn: "here", durationMinutes: 30, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() } });
    const { webhook } = await ok(laptopC, "POST", "/api/webhooks", { name: "Feeder", prompt: "Read it.", botId: bot.id });
    const isOn = async (server: LinkedServer, kind: "routines" | "webhooks", id: string) => ((await ok(server, "GET", `/api/${kind}`, undefined, OWN_ONLY))[kind] as any[]).find((one) => one.id === id)?.enabled;
    await ok(desktopF, "PATCH", `/api/bots/${bot.id}`, { hidden: true });
    expect([await isOn(laptopC, "routines", routine.id), await isOn(laptopC, "webhooks", webhook.id)]).toEqual([false, false]);
    const resumesAsSeenOn = async (server: LinkedServer) => ((await ok(server, "GET", "/api/bots?messages=0")).bots as any[]).find((one) => one.id === bot.id)?.pausedByArchive;
    await expect.poll(() => resumesAsSeenOn(desktopF), POLL).toEqual([`routine:${routine.id}`, `webhook:${webhook.id}`]);

    const { confirm } = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await moved(bot, laptopC, desktopF, confirm);
    await expect.poll(async () => (await recordOn(desktopF, bot))?.movedTo, POLL).toBeUndefined();
    expect(await recordOn(desktopF, bot)).toMatchObject({ hidden: true });
    expect(await isOn(desktopF, "routines", routine.id)).toBe(false);
    await expect.poll(() => resumesAsSeenOn(laptopC), POLL).toEqual([`routine:${routine.id}`, `webhook:${webhook.id}`]);

    await ok(desktopF, "PATCH", `/api/routines/${routine.id}`, { schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 15_000 } }, OWN_ONLY);
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { hidden: false });
    expect(await isOn(desktopF, "routines", routine.id)).toBe(true);
    await expect.poll(async () => ((await ok(desktopF, "GET", "/api/routines", undefined, OWN_ONLY)).runs as any[]).filter((run) => run.routineId === routine.id && run.status === "completed").length, { ...POLL, timeout: 120_000 }).toBeGreaterThan(0);
    await ok(desktopF, "PATCH", `/api/routines/${routine.id}`, { enabled: false }, OWN_ONLY);
    await idle(desktopF, bot);

    await moved(bot, desktopF, laptopC);
    await expect.poll(() => isOn(laptopC, "webhooks", webhook.id), POLL).toBe(true);

    const again = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await moved(bot, laptopC, desktopF, again.confirm);
    await ok(desktopF, "PATCH", `/api/bots/${bot.id}`, { hidden: true });
    await moved(bot, desktopF, laptopC);
    await expect.poll(async () => (await recordOn(laptopC, bot))?.movedTo, POLL).toBeUndefined();
    expect(await isOn(laptopC, "webhooks", webhook.id)).toBe(false);
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { hidden: false });
    expect(await isOn(laptopC, "webhooks", webhook.id)).toBe(true);
  }, 300_000);

  it("a reminder due while its bot was archived arrives once and late, on the device the bot moved to meanwhile", async () => {
    const bot = await made("Dunnock");
    await says(laptopC, bot, "Remind me.", [{ tool: "wait_until", arguments: { label: "Water the ferns", kind: "time", minutes: 1 } }]);
    await expect.poll(async () => (await waitsOn(laptopC, bot)).length, POLL).toBe(1);
    await idle(laptopC, bot);
    await ok(desktopF, "PATCH", `/api/bots/${bot.id}`, { hidden: true });
    const { confirm } = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await moved(bot, laptopC, desktopF, confirm);
    await expect.poll(async () => (await recordOn(desktopF, bot))?.movedTo, POLL).toBeUndefined();
    const heard = async () => ((await ok(desktopF, "GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, OWN_ONLY)).messages as any[]).filter((message) => message.wait || message.tool?.name.startsWith("notice:")).map((message) => message.text ?? message.tool.name);
    await new Promise((resolve) => setTimeout(resolve, 65_000));
    expect(await heard()).toEqual([]);
    expect(await waitsOn(desktopF, bot)).toHaveLength(1);
    await ok(laptopC, "PATCH", `/api/bots/${bot.id}`, { hidden: false });
    await expect.poll(heard, POLL).toEqual(["notice: “Water the ferns” is late because the bot was archived.", "Reminder: Water the ferns."]);
    expect(await waitsOn(desktopF, bot)).toEqual([]);
  }, 240_000);

  it("keeps every wait on the device it was leaving when the move stops halfway, they still fire there, and the person hears why it did not move", async () => {
    const bot = await made("Osprey");
    const report = join(scratch, "report.txt");
    await says(laptopC, bot, "Watch the report.", [
      { tool: "wait_until", arguments: { label: "the report", kind: "file_exists", path: report } },
      { tool: "list_waits", arguments: {}, delayMs: 15_000 },
    ]);
    await expect.poll(async () => (await waitsOn(laptopC, bot)).length, POLL).toBe(1);
    const { confirm } = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    await ok(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id, confirm });
    await expect.poll(() => recordOn(desktopF, bot), POLL).toBeDefined();
    await desktopF.stop();
    try {
      await expect.poll(async () => (await moveOf(laptopC, bot))?.state, { ...POLL, timeout: 150_000 }).toBe("failed");
      const { notifications } = await ok(laptopC, "GET", "/api/notifications");
      const told = "Osprey didn't move to desktop-f and is still on laptop-c. desktop-f stopped answering.";
      expect((notifications as any[]).filter((one) => one.botId === bot.id && one.body.startsWith(told))).toHaveLength(1);
      expect(JSON.stringify((await ok(laptopC, "GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages)).toContain(told);
      expect(await waitsOn(laptopC, bot)).toMatchObject([{ label: "the report" }]);
      writeFileSync(report, "done");
      await expect.poll(async () => JSON.stringify((await ok(laptopC, "GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages), POLL).toContain("the report: done.");
    } finally {
      await desktopF.start();
    }
  }, 240_000);

  it.each([
    ["on the new device when the move goes through", "Dotterel", "bot-move-live", "moved"],
    ["on the old device when the new one had taken the bot in but the move fails", "Whimbrel", "bot-move-done", "failed"],
  ] as const)("a reminder whose time comes during the move fires exactly once, %s", async (_where, name, route, ends) => {
    const bot = await made(name);
    const due = Date.now() + 30_000;
    const at = new Date(due).toISOString();
    await says(laptopC, bot, "Remind me twice.", [
      { tool: "wait_until", arguments: { label: "tea", kind: "time", at } },
      { tool: "wait_until", arguments: { label: "stretch", kind: "time", at, follow_up: "Stretch along." } },
    ]);
    await expect.poll(async () => (await waitsOn(laptopC, bot)).length, POLL).toBe(2);
    await idle(laptopC, bot);
    const said = async () => {
      const chats = await Promise.all(linked.servers.map(async (server) => (await recordOn(server, bot)) ? (await ok(server, "GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, OWN_ONLY)).messages as any[] : []));
      return linked.servers.flatMap(({ host }, at) => chats[at]!.flatMap(({ text }) => (text === "Reminder: tea." || text === "Stretching." ? [`${host}: ${text}`] : []))).sort();
    };
    for (const server of linked.servers) writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "stretch", match: ["Stretch along."], steps: [], reply: "Stretching." }] } }));
    const toDesktop = linked.wires[1]!;
    toDesktop.passed.length = 0;
    const undo = ends === "failed" ? toDesktop.replaceAnswer((sent) => sent.route === route, { status: 409, error: "No." }) : () => {};
    const heldBack = toDesktop.hold((sent) => sent.route === (ends === "failed" ? "bot-move-abandon" : route));
    try {
      await ok(laptopC, "POST", `/api/device-moves/${bot.id}`, { deviceId: desktopF.id });
      await expect.poll(() => toDesktop.passed.some((sent) => sent.route === route), POLL).toBe(true);
      expect(Date.now()).toBeLessThan(due);
      await new Promise((resolve) => setTimeout(resolve, due + 3_000 - Date.now()));
      expect(await recordOn(desktopF, bot)).toMatchObject({ movedTo: { state: "moving" } });
      expect((await said()).filter((line) => line.startsWith(desktopF.host))).toEqual([]);
    } finally {
      heldBack();
      undo();
    }
    await expect.poll(async () => (await moveOf(laptopC, bot))?.state, POLL).toBe(ends);
    const { host } = ends === "moved" ? desktopF : laptopC;
    const once = [`${host}: Reminder: tea.`, `${host}: Stretching.`];
    await expect.poll(said, { ...POLL, timeout: 90_000 }).toEqual(once);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    expect(await said()).toEqual(once);
    expect(await Promise.all(linked.servers.map((server) => waitsOn(server, bot)))).toEqual([[], []]);
  }, 300_000);

  it.runIf(process.platform === "linux")("what stays stops working on the device it left, and is not back in force when the bot returns", async () => {
    const bot = await made("Heron");
    const engines = () => readdirSync("/proc").filter((pid) => {
      try { return /^\d+$/u.test(pid) && readlinkSync(`/proc/${pid}/cwd`).includes(bot.id); } catch { return false; }
    });
    await says(laptopC, bot, "Hello.", []);
    await expect.poll(async () => JSON.stringify((await ok(laptopC, "GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages), POLL).toContain("Done.");
    await idle(laptopC, bot);
    expect(engines()).not.toEqual([]);
    await ok(laptopC, "POST", "/api/mcp/servers", { name: "herons", command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP], bot: bot.id });
    await ok(laptopC, "PATCH", "/api/mcp/servers/herons", { enabled: true });
    const toolServerOn = async () => ((await ok(laptopC, "GET", "/api/mcp/servers")).servers as any[]).find((server) => server.name === "herons")?.enabled;
    expect(await toolServerOn()).toBe(true);

    const plan = await ok(laptopC, "GET", `/api/device-moves/${bot.id}/plan?deviceId=${desktopF.id}`);
    expect(plan.staysBehind).toEqual([{ kind: "toolServer", names: ["herons"] }]);
    await moved(bot, laptopC, desktopF, plan.confirm);
    expect(await toolServerOn()).toBe(false);
    await expect.poll(engines, { timeout: 10_000, interval: 250 }).toEqual([]);

    await moved(bot, desktopF, laptopC);
    expect(await toolServerOn()).toBe(false);
  }, 240_000);

  it("a bot cannot confirm what stays behind: on Supervised the person sees the list and answers", async () => {
    const [lead, bot] = [await made("Lead"), await made("Plover")];
    await setMode(laptopC.url, "supervised");
    await ok(laptopC, "POST", "/api/webhooks", { name: "Orders", prompt: "Read it.", botId: bot.id });
    const start = { action: "device-move.start", input: { botId: bot.id, deviceId: desktopF.id } };
    const answer = async (behavior: "allow" | "deny") => {
      await says(laptopC, lead, `Move Plover, ${behavior}.`, [
        { tool: "tako_action", arguments: { ...start, input: { ...start.input, confirm: "0".repeat(32) } }, expectError: true },
        { tool: "tako_action", arguments: start, anyOutcome: true },
      ]);
      let card: any;
      await expect.poll(async () => {
        card = ((await ok(laptopC, "GET", `/api/threads/${lead.threadId}/messages?limit=100`)).messages as any[]).map((message) => message.card).find((one) => one?.requestId && !one.answered);
        return Boolean(card);
      }, POLL).toBe(true);
      expect(card.subtitle).toContain("Orders");
      await ok(laptopC, "POST", `/api/threads/${lead.threadId}/respond`, { requestId: card.requestId, behavior }, { "sec-fetch-site": "same-origin", origin: laptopC.url });
      await idle(laptopC, lead);
    };
    await answer("deny");
    expect(await moveOf(laptopC, bot)).toBeNull();
    await answer("allow");
    await expect.poll(async () => (await moveOf(laptopC, bot))?.state, POLL).toBe("moved");
  }, 180_000);
});
