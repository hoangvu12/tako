import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { z } from "zod";

import type { Action } from "../action-catalog/action.ts";
import { requiredFields, routeCall } from "../action-catalog/call.ts";
import { ACTION_CATALOG } from "../action-catalog/index.ts";
import { AGENT_BROWSER_VERSION } from "../browser-engine-release.ts";
import { createJobStore } from "../control/jobs/job-store.ts";
import { skillMd } from "./app-skills.ts";
import { removeTempDir } from "./cleanup.ts";
import { launchRestartableServer, type RestartableServer } from "./restartable-server.ts";

type Input = Record<string, unknown>;

let server: RestartableServer, standIns: string;

async function send(method: string, path: string, body?: Uint8Array | string, type = "application/json"): Promise<{ status: number; text: string }> {
  const response = await fetch(`${server.url}${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": type }, body: body as RequestInit["body"] }), signal: AbortSignal.timeout(20_000) });
  return { status: response.status, text: await response.text() };
}
const read = async (path: string) => JSON.parse((await send("GET", path)).text);
const made = async (path: string, body: unknown, type?: string) => JSON.parse((await send("POST", path, body instanceof Uint8Array ? body : JSON.stringify(body), type)).text);

function sample(field: z.ZodType): unknown {
  if (field instanceof z.ZodOptional || field instanceof z.ZodNullable) return sample(field.unwrap() as z.ZodType);
  if (field instanceof z.ZodEnum) return field.options[0];
  if (field instanceof z.ZodLiteral) return field.value;
  if (field instanceof z.ZodBoolean) return true;
  if (field instanceof z.ZodNumber) return Math.max(1, field.minValue ?? 1);
  if (field instanceof z.ZodArray) return [];
  if (field instanceof z.ZodRecord) return {};
  if (field instanceof z.ZodUnion) return sample(field.options[0] as z.ZodType);
  if (field instanceof z.ZodObject) return sampleOf(field);
  if (field instanceof z.ZodString) return "sample";
  return null;
}
function sampleOf(shape: z.ZodObject): Input {
  const fields = Object.entries(shape.shape as Record<string, z.ZodType>);
  const names = requiredFields(shape);
  const required = fields.filter(([name]) => names.has(name));
  return Object.fromEntries((required.length ? required : fields.slice(0, 1)).map(([name, field]) => [name, sample(field)]));
}

interface World { bot: string; thread: string; model: unknown; project: string; folder: string; routine: string; webhook: string; message(): Promise<string> }

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const DEVICE = "0a1b2c3d4e5f";
const HANDLE = "0a1b2c3d4e5f0a1b2c3d4e5f0a1b2c3d";
const FLOW = "0a1b2c3d-4e5f-4a1b-8c2d-3e4f5a6b7c8d";
const DAY = new Date().toISOString().slice(0, 10);

const onMessage = async (world: World) => ({ messageId: await world.message() });
const mcp = async () => { await send("POST", "/api/mcp/servers", JSON.stringify({ name: "sample", command: "true" })); return {}; };
const skillOf = async ({ bot }: World) => { await made(`/api/bots/${bot}/skill-template`, { text: skillMd("sample") }); return "sample"; };
const savedPreset = async () => ({ id: (await made("/api/voice/presets", { name: "Sample", parts: { live: "gemini" } })).id });
const doc = { docId: `d_${DEVICE}` };
const telegram = { platform: "telegram" };

const toDoItem = async (name: string): Promise<string> => (await made("/api/to-do", { name })).id;
const jobOf = ({ bot }: World) => {
  createJobStore((id) => join(server.dataDir, "bots", id)).save(bot, { id: "start-a-game", title: "Start a game", window: "Game house", learnedAt: 1, firstTookMs: 1, requests: [], ways: [{ system: "linux", blanks: [], steps: [{ do: "open", shown: [] }], places: [] }] });
  return { jobId: "start-a-game" };
};
const INPUT: Readonly<Record<string, Input | ((world: World) => Input | Promise<Input>)>> = {
  "bot.set-model": ({ model }) => ({ modelSelection: model }), "thread.set-model": ({ model }) => ({ modelSelection: model }),
  "bot.set-cloud-backend": { cloudBackend: "vps" }, "bot.set-helper-model": { helperModel: true }, "bot.set-reply-style": { replyStyle: "default" },
  "bot.set-connector-tools": { connectorTools: {} },
  "thread.move-to-worktree": async ({ bot, folder }) => ({ threadId: (await made(`/api/bots/${bot}/tasks`, { title: "Roof", cwd: folder, select: false })).task.threadId }),
  "project.add": ({ folder }) => ({ path: folder }), "project.rename": { name: "Garden" }, "project.set-setup-command": { setupCommand: "npm ci" }, "project.set-clearing": { clearing: "off" },
  "project.set-folder": async ({ folder }) => ({ folder: { deviceId: JSON.parse((await send("GET", "/api/devices")).text).devices[0].id, path: folder } }),
  "config.set-vps": { vps: {} }, "config.set-profile": { profile: { name: "Sam" } },
  "bot.set-cwd": () => ({ cwd: server.dataDir }),
  "bot.soul-apply-file": async ({ bot }) => ({ expectedRevision: (await read(`/api/bots/${bot}/history`)).revision }),
  "bot.soul-discard-file": async ({ bot }) => ({ expectedRevision: (await read(`/api/bots/${bot}/history`)).revision }),
  "bot.history-rollback": async ({ bot }) => {
    await send("PATCH", `/api/bots/${bot}`, JSON.stringify({ soul: "Be brief." }));
    const { rows, revision } = await read(`/api/bots/${bot}/history`);
    return { id: rows.find((row: { field: string }) => row.field === "soul").id, expectedRevision: revision };
  },
  "known-job.get": jobOf, "known-job.delete": jobOf,
  "skill.changes": async (world) => ({ name: await skillOf(world) }),
  "skill.edit-file": async (world) => ({ name: await skillOf(world), file: "SKILL.md", text: skillMd("sample", "Does more.") }),
  "skill.roll-back": async (world) => {
    const name = await skillOf(world), at = `/api/bots/${world.bot}/skills/${name}`;
    await send("PUT", `${at}/file`, JSON.stringify({ file: "SKILL.md", text: skillMd(name, "Does more.") }));
    return { name, change: (await read(`${at}/changes`)).changes[0].id };
  },
  "memory.search": { query: "tea" },
  "memory.add": { type: "world", fact: "The Tea room opens at four.", meta: { kind: "place", name: "Tea room" } },
  "memory.change": { text: "Tea is at five." },
  "memory.forget-many": { ids: ["no-such-fact"] },
  "memory.notes": { path: "MEMORY.md", text: "Tea is at four." },
  "memory.held": { from: "sample", chunks: ["Tea is at four."] },
  "doc.read": doc, "doc.update": doc, "doc.restore": doc, "doc.delete": doc,
  "library.pin": { pinned: true, documentId: doc.docId },
  "msg.truncate": onMessage, "msg.active-branch": onMessage, "msg.react": async (world) => ({ messageId: await world.message(), emoji: "👍" }),
  "thread.pin-message": async (world) => ({ pinnedMessageId: await world.message() }),
  "thread.regenerate-title": async (world) => { await world.message(); return {}; },
  "tracked-task.finish": { taskKey: "T-1" },
  "request.status": { requestId: HANDLE }, "request.interrupt": { requestId: HANDLE },
  "msg.file": { messageId: DEVICE }, "msg.file-preview": { messageId: DEVICE, preview: "1" },
  "attachment.upload": { base64: PIXEL },
  "attachment.remove": async () => ({ name: (await made("/api/attachments", Buffer.from(PIXEL, "base64"), "image/png")).path.split("/").at(-1) }),
  "file.upload": { name: "note.txt", type: "text/plain" },
  "thread.create-with-cwd": () => ({ cwd: server.dataDir }),
  "thread.set-link": { link: "https://example.com" },
  "backup.make": ({ bot, thread }) => ({ botId: bot, threadId: thread }),
  "section.delete": { section: "Desk" }, "section.rename": { section: "Desk", name: "Front desk" }, "section.set-members": { section: "Desk" },
  "custom-domain.set": { domain: "https://tako.example.com" },
  "events.set-instant": { on: false }, "check-in.set": { enabled: false }, "tell-me.remove": { rule: "quiet" },
  "to-do.add": { name: "Renew the passport" }, "to-do.change": async () => ({ id: await toDoItem("Call the bank"), line: "They open at nine" }),
  "to-do.finish": async () => ({ id: await toDoItem("Pay the rent"), state: "done" }), "to-do.remove": async () => ({ id: await toDoItem("Buy a lamp") }),
  "computer-host.remove": { computerId: DEVICE },
  "config.set-worktree-folder": { worktrees: { folder: null } },
  "config.set-browser-engine": { browserEngine: { idleTimeoutMinutes: 30 } },
  "config.set-browser-profiles": { browserProfiles: [], expectedBrowserProfiles: [] },
  "browser.recent-picture": { index: "1" },
  "evidence.step": { generation: DEVICE, step: "step-000001.jpg" },
  "pairing.cancel": async () => ({ id: (await made("/api/auth/pairing", { label: "Pocket" })).id }),
  "device.set-name": onThisDevice, "device.set-always-on": onThisDevice,
  "home.set": async () => ({ home: (await onThisDevice()).id }), "home.plan": async () => ({ home: (await onThisDevice()).id }),
  "bot.create-on-device": async () => ({ onDevice: (await onThisDevice()).id }),
  "device-move.plan": async () => ({ deviceId: (await onThisDevice()).id }), "device-move.start": async () => ({ deviceId: (await onThisDevice()).id }),
  "device.engine-models": { id: "claude" },
  "config.set-talking-style": { talkingStyle: "warm" },
  "engine.set-config-dir": { configDir: "~/.claude-sample" },
  "engine.unhide": async () => { await send("PATCH", "/api/instances/claude", JSON.stringify({ hidden: true })); return { hidden: false }; },
  "engine.set-tools": { tools: true }, "engine.set-icon": { icon: null },
  "engine.remove": async () => ({ id: (await made("/api/instances/claude-accounts", { displayName: "Second" })).instanceId }),
  "config.set-new-bot-defaults": ({ model }) => ({ defaultModelSelection: model }),
  "config.set-automatic-recovery": { automaticRecovery: { enabled: true } },
  "key.test": { provider: "xai" }, "provider.models": { provider: "openai" }, "provider.connect": { provider: "openai" },
  "usage": { from: DAY, to: DAY }, "usage.csv": { from: DAY, to: DAY }, "usage.traces": { from: DAY, to: DAY },
  "voice.local-prepare": { model: undefined }, "voice.local-cancel": { model: undefined }, "voice.local-remove": { model: undefined },
  "live.voices": { id: "deepgram" }, "live.models": { id: "deepgram", use: "answering" },
  "live.preset-change": async () => ({ ...await savedPreset(), name: "Renamed" }), "live.preset-delete": savedPreset, "live.preset-use": { id: "deepgram" },
  "spend.set-cap": ({ bot }) => ({ id: bot }),
  "allowance.auto": { on: false },
  "mcp.add": { name: "another", command: "true" }, "mcp.import": { json: JSON.stringify({ mcpServers: { third: { command: "true" } } }) },
  "mcp.update": async () => ({ ...await mcp(), command: "false" }), "mcp.set-enabled": mcp, "mcp.disable": mcp, "mcp.set-apps": mcp, "mcp.test": mcp, "mcp.sign-in": mcp,
  "mcp.sign-in-cancel": mcp, "mcp.sign-out": mcp, "mcp.remove": mcp,
  "mcp.sign-in-status": async () => ({ ...await mcp(), flowId: FLOW }), "mcp.sign-in-finish": async () => ({ ...await mcp(), flowId: FLOW }), "mcp.sign-in-cancel-flow": async () => ({ ...await mcp(), flowId: FLOW }),
  "connector.sign-in-status": { handle: HANDLE }, "connector.sign-in-finish": { handle: HANDLE }, "connector.disconnect": { accountId: HANDLE.slice(0, 16) },
  "app-token.device-poll": { handle: HANDLE }, "app-token.remove": { accountId: HANDLE.slice(0, 16) },
  "messenger.get": telegram, "messenger.allow": { ...telegram, id: "12345" }, "messenger.remove-access": { ...telegram, groupId: "12345" }, "messenger.disconnect": telegram,
  "team.import-file": async ({ bot }) => ({ document: await made("/api/teams/export", { botIds: [bot] }) }),
  "team.import-project": async ({ bot }) => ({ cwd: server.dataDir, document: await made("/api/teams/export", { botIds: [bot] }) }),
  "team.scout": () => ({ cwd: server.dataDir }), "team.scout-directory": () => ({ cwd: server.dataDir }),
  "team-library.github": { url: "https://github.com/example/sample/blob/main/team.json" },
  "config.set-tts-provider": { tts: { provider: "system" } }, "config.set-tts-server": { tts: { baseUrl: "http://127.0.0.1:9" } },
  "workspace.set-banner": { base64: PIXEL },
};

async function onThisDevice(): Promise<{ id: string }> {
  const { devices } = await read("/api/devices");
  return { id: devices.find((one: { self?: boolean }) => one.self)?.id ?? devices[0].id };
}

function byPath(action: Action, world: World): Input {
  const ids: Array<[RegExp, Input]> = [
    [/\/api\/bots\/:id/, { id: world.bot }], [/\/api\/threads\/:id/, { id: world.thread }], [/\/api\/routines\/:id/, { id: world.routine }],
    [/\/api\/webhooks\/:id/, { id: world.webhook }], [/\/api\/instances\/:id/, { id: "claude" }], [/:bot\/:conversation/, { bot: world.bot, conversation: world.thread }],
  ];
  const byField: Input = { botId: world.bot, threadId: world.thread, projectId: world.project, routineId: world.routine, botIds: [world.bot], threadIds: [world.thread], projectIds: [world.project] };
  const required = requiredFields(action.input);
  return Object.assign({}, Object.fromEntries(Object.entries(byField).filter(([name]) => required.has(name))), ...ids.filter(([path]) => path.test(action.path)).map(([, input]) => input));
}

async function newWorld(): Promise<World> {
  const { bot } = await made("/api/bots", { name: "Sample", section: "Desk" });
  const { task } = await made(`/api/bots/${bot.id}/tasks`, { title: "Draft" });
  const folder = join(standIns, "sample-project");
  mkdirSync(folder, { recursive: true });
  const { project } = await made("/api/projects", { path: folder });
  const { routine } = await made("/api/routines", { name: "Tidy", prompt: "Tidy up.", botId: bot.id, enabled: false, schedule: { type: "daily", time: "09:00", weekdays: [1] } });
  const { webhook } = await made("/api/webhooks", { name: "Orders", prompt: "Read it.", botId: bot.id });
  return {
    bot: bot.id, thread: task.threadId, model: bot.modelSelection, project: project.id, folder, routine: routine.id, webhook: webhook.id,
    async message() {
      await made(`/api/bots/${bot.id}/messages`, { text: "Hello.", threadId: task.threadId });
      let id: string | undefined;
      await expect.poll(async () => { const { messages } = await read(`/api/threads/${task.threadId}/messages`); id = messages[0]?.id; return messages.length; }, { timeout: 20_000 }).toBeGreaterThan(1);
      await expect.poll(async () => (await read("/api/bots?messages=0")).bots.find((one: { id: string }) => one.id === bot.id).tasks.find((one: { threadId: string }) => one.threadId === task.threadId).busy ?? false, { timeout: 20_000 }).toBe(false);
      return id!;
    },
  };
}

const TEAM = { format: "tako.team", version: 2, team: { name: "Sample", members: [{ key: "lead", name: "Lead", title: "Lead", description: "Leads.", appearance: { color: "purple" } }] } };
function onGithub(url: string, content: unknown): void {
  const file = join(standIns, "raw-github", new URL(url).pathname);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(content));
}

const REFUSED_HERE: ReadonlyArray<{ because: string; says: RegExp; actions: readonly string[] }> = [
  { because: "the desktop app isn't running there", says: /the app on .* isn't running/, actions: ACTION_CATALOG.map(({ id }) => id).filter((id) => id.startsWith("desktop.")) },
  { because: "needs a rented computer (VPS)", says: /VPS|No such computer/, actions: "computer.provision computer.screenshot computer.sleep computer.remove vps.restart vps.remove computer-host.remove".split(" ") },
  { because: "needs a second device or a phone", says: /already|No device is named|phone/, actions: "device-move.plan device-move.start device-thread.start mobile.pairing mobile.unpair".split(" ") },
  { because: "needs an account or a key of the person's", says: /key|sign-in|Sign-in|account|login|server owner|Telegram|There is no such app|finished sign-in|bots that exist|no such session|OpenAI-compatible|Antigravity/, actions: "engine.sign-in-status engine.sign-in-cancel engine.sign-out engine.add-antigravity engine.set-config-dir engine.set-tools engine.set-reply-wait engine.leftover-files engine.leftover-files-remove provider.connect key.test login.set-bots login.delete onepassword.set-vault-bots connector.app-actions connector.sign-in connector.sign-in-finish app-token.device-start app-token.remove messenger.allow messenger.remove-access tts.add-voice tts.speak updates.apply updates.set-automatic updates.progress session.revoke live.voices live.models".split(" ") },
  { because: "only takes a request from the desktop app on its own computer", says: /Only the desktop app/, actions: "setup-import.scan setup-import.bots setup-import.grok setup-import.apply setup-import.channels setup-import.notes".split(" ") },
  { because: "needs a server reached by its address, with a sign-in", says: /reached by URL/, actions: "mcp.sign-in mcp.sign-in-status mcp.sign-in-finish mcp.sign-in-cancel mcp.sign-in-cancel-flow mcp.sign-out".split(" ") },
  { because: "needs something a bot or a person made while working", says: /[a-z]/, actions: "preset.delete secret.remove bot.soul-apply-file bot.soul-discard-file memory.forget memory.change memory.undo doc.read doc.update doc.restore doc.delete library.pin design.read design.rename design.delete msg.truncate queue.cancel queue.steer command.output card.mark connector-card.status connector-card.dismiss setup-card.pick thread.compact tracked-task.finish msg.tool-output msg.image msg.file msg.file-preview request.status request.interrupt thread.undo proactive.stop waits.cancel routine-run.cancel notification.read storage.clean-chat evidence.step limits.after-reset usage.trace offer.answer kept.use kept.remove inbox.read inbox.done live.end".split(" ") },
  { because: "needs the browser or a voice to be installed", says: /agent-browser is not installed|no longer kept|profile|getting ready/, actions: "bot.set-browser-profile browser.recent-picture browser-sites browser-sites.sign-out voice.local-speak".split(" ") },
  { because: "saves a rule only on the person's yes on its card, or at Full access", says: /Only the person adds a rule/, actions: ["permissions.propose-rule"] },
  { because: "moves only a thread that works in a project, and to a second device", says: /main chat doesn't move/, actions: ["thread.move-to-device"] },
  { because: "needs git, which isn't among this server's programs", says: /git was not found/, actions: ["thread.move-to-worktree"] },
  { because: "needs one of the four voices that are behind a switch", says: /No model on this computer/, actions: ["voice.runs-on"] },
  { because: "takes a choice this server doesn't have", says: /Only your helper|backup model|link|turned off/, actions: "bot.set-sidebar-hidden config.set-automatic-recovery team-library.grok".split(" ") },
];

export const NOT_CALLED: Readonly<Record<string, string>> = {
  "engine.install": "downloads an engine from the internet",
  "custom-domain.set": "looks the domain up on the internet",
  ...Object.fromEntries(ACTION_CATALOG.filter(({ id }) => id.startsWith("voice.own-")).map(({ id }) => [id, "is there only while TAKO_FOUR_VOICES is on"])),
};

async function putEngineBack(): Promise<void> {
  const { status, text } = await send("PATCH", "/api/instances/claude", JSON.stringify({ hidden: false, cli: join(import.meta.dirname, "fake-claude-cli.ts") }));
  expect(status, text).toBe(200);
}

async function call(action: Action): Promise<{ status: number; text: string }> {
  const world = await newWorld();
  const own = INPUT[action.id];
  const input = { ...sampleOf(action.input), ...byPath(action, world), ...(typeof own === "function" ? await own(world) : own) };
  const request = routeCall(action, action.input.parse(input));
  const answer = await send(request.method, request.path, request.body?.bytes, request.body?.type);
  await send("DELETE", `/api/bots/${world.bot}`);
  if (action.method === "PATCH" && action.path === "/api/instances/:id") await putEngineBack();
  return answer;
}

const PARTS = 5;
const PART_FILE = /^every-action-(\d+)\.e2e\.test\.ts$/;
export const isPartFile = (file: string) => PART_FILE.test(file);
const partOf = (file: string) => Number(PART_FILE.exec(basename(file))![1]);
export const actionsIn = (file: string) => ACTION_CATALOG.filter((one) => !one.personOnly && !Object.hasOwn(NOT_CALLED, one.id)).filter((_, place) => place % PARTS === partOf(file) - 1);

export function checkActionsIn(file: string): void {
  beforeAll(async () => {
    standIns = mkdtempSync(join(tmpdir(), "tako-every-action-"));
    const programs = join(standIns, "programs");
    mkdirSync(programs);
    writeFileSync(join(programs, "agent-browser"), `#!/bin/sh\necho "agent-browser ${AGENT_BROWSER_VERSION}"\n`, { mode: 0o755 });
    onGithub("https://raw.githubusercontent.com/example/sample/main/team.json", TEAM);
    server = await launchRestartableServer({ scripted: true, pathFirst: programs, env: {
      TAKO_TEST_SKILL_SITE: join(standIns, "raw-github"), NODE_OPTIONS: `--import ${pathToFileURL(join(import.meta.dirname, "skill-site.mjs")).href}`,
    } });
  }, 60_000);
  afterAll(async () => { await server?.close(); await removeTempDir(standIns); }, 60_000);

  it(`does what every Action a bot may call says, or is refused for a reason written down here, part ${partOf(file)} of ${PARTS}`, async () => {
    const wrong: string[] = [];
    for (const action of actionsIn(file)) {
      const { status, text } = await call(action);
      const refused = REFUSED_HERE.find(({ actions }) => actions.includes(action.id));
      const isDone = status >= 200 && status < 300;
      const asWritten = refused ? !isDone && !text.includes("no route") && refused.says.test(text) : isDone;
      if (!asWritten) wrong.push(`${action.id} (${refused ? `refused, as it ${refused.because}` : "done"}) answered ${status}: ${text.slice(0, 240)}`);
    }
    expect(wrong, "give the Action the input it needs in INPUT, or list it in REFUSED_HERE with its reason").toEqual([]);
  }, 600_000);
}
