import { z } from "zod";

import { botMoveRefusal } from "../bot-moves.ts";
import { livesOn, type MovedOutEntries } from "../device-move/moved-out.ts";
import type { McpServerSpec, RemoteMcpSpec } from "../contracts.ts";
import { onlineDevice, whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { THREADS_USE, type ThreadsUse } from "../../../packages/shared/wire.ts";
import { ABOUT_OWNER, botScope, userScope } from "../memory-library.ts";
import { memoryProjection, memoryRecall, memoryUpdate, type MemoryTurn } from "../memory-library-tools.ts";
import type { WriteTrust } from "../memory-trust.ts";
import { threadSkillsBlock, type AppSkillsHost } from "../host/app-skills.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { BotRecord, Store } from "../store.ts";
import { botPersona } from "../system-prompt.ts";
import { threadSkills } from "../thread-picks.ts";

const SKILLS_MAX_CHARS = 16_000;

export const hostedBot = z.object({ ownerDeviceId: z.string().min(1), botId: z.string().min(1) });
export type HostedBot = z.infer<typeof hostedBot>;

export const botApps = z.object({ composio: z.boolean().optional(), connectorTools: z.custom<BotRecord["connectorTools"]>().optional(), connectorScopes: z.custom<BotRecord["connectorScopes"]>().optional() });
export type BotApps = z.infer<typeof botApps>;
export const remoteScope = z.object({ allow: z.array(z.string()).optional(), deny: z.array(z.string()).optional() });
export const readOnlyApprovals = z.literal("read-only");
export const botLimits = z.object({ apps: botApps, toolScope: remoteScope.optional(), computer: z.string().optional(), approvals: readOnlyApprovals.optional() });
export type BotLimits = z.infer<typeof botLimits>;
export const readOnlyOf = (bot: Pick<BotRecord, "approvals">): "read-only" | undefined => (bot.approvals === "read-only" ? "read-only" : undefined);
export const appsOf = ({ composio, connectorTools, connectorScopes }: BotApps): BotApps => ({ composio, connectorTools, connectorScopes });

const writeTrust = z.union([
  z.object({ from: z.literal("person") }),
  z.object({ from: z.literal("outside"), source: z.enum(["tool", "web", "other-bot"]), personSaid: z.array(z.string()).readonly().optional() }),
]);

const saveForPersona = linkRoute("remote-persona-memory",
  z.object({ botId: z.string().min(1), body: z.record(z.string(), z.unknown()), trust: writeTrust }),
  z.record(z.string(), z.unknown()));

const recallForPersona = linkRoute("remote-persona-recall",
  z.object({ botId: z.string().min(1), ask: z.object({ query: z.string().optional(), path: z.string().optional(), within: z.string().optional(), limit: z.number().optional() }) }),
  z.object({ text: z.string(), isError: z.literal(true).optional() }));

const readPersona = linkRoute("remote-persona-read",
  z.object({ botId: z.string().min(1), threadId: z.string().min(1) }),
  z.object({
    name: z.string(), persona: z.string(), soul: z.string(), memory: z.string(), skills: z.array(z.object({ name: z.string(), text: z.string() })),
    threadSkills: z.array(z.object({ name: z.string(), description: z.string() })),
    mcp: z.record(z.string(), z.object({ type: z.enum(["http", "sse"]), url: z.string(), headers: z.record(z.string(), z.string()) })),
    mcpServersOff: z.array(z.string()).default([]), threadsUse: z.enum(THREADS_USE).optional(), apps: botApps, toolScope: remoteScope.nullable().optional(), computer: z.string().nullable().optional(), approvals: readOnlyApprovals.nullable().optional(),
  }));

const readForThread = linkRoute("remote-persona-skill",
  z.object({ botId: z.string().min(1), threadId: z.string().min(1), name: z.string().min(1), file: z.string().optional() }),
  z.object({ text: z.string(), isError: z.literal(true).optional() }));

export type PersonaRead = Promise<z.output<typeof readPersona.output>>;
type ReadPersona = Omit<z.output<typeof readPersona.output>, "apps" | "toolScope" | "computer" | "approvals">;
type SkillRequest = { name?: string; file?: string; query?: string };
export interface TurnPersona { name?: string; persona: string; soul: string; memory: string; skills: string; threadSkills: string; threadSkillNames: string[]; mcp: Record<string, RemoteMcpSpec>; mcpServersOff?: string[]; threadsUse?: ThreadsUse }

export interface PersonasDeps {
  link: DeviceLink;
  store: Pick<Store, "ownBot">;
  ownerNow(botId: string): string | undefined;
  movedOut: Pick<MovedOutEntries, "get">;
  skills: { listBotSkills(bot: BotRecord): Array<{ name: string; enabled: boolean }>; readBotSkillFile(bot: BotRecord, name: string): string | null } & Pick<AppSkillsHost, "namedSkills" | "readSkillTool">;
  mcp(bot: BotRecord, threadId: string): Promise<Record<string, McpServerSpec>>;
  drainQueue(): void;
}

export const UNKNOWN_LIMITS: BotLimits = { apps: { composio: false }, toolScope: { allow: ["native:*"] }, computer: "off" };
const PLAIN: TurnPersona = { persona: "You run one task another device sent here.", soul: "", memory: "", skills: "", threadSkills: "", threadSkillNames: [], mcp: {}, threadsUse: "bot" };

const statusOf = (result: Record<string, unknown>) => result.ok === true ? 200 : 400;
const hostedTurn = (bot: Pick<BotRecord, "id" | "name">, trust: WriteTrust): MemoryTurn =>
  ({ scope: botScope(bot.id), shared: userScope(ABOUT_OWNER), writer: { id: bot.id, name: bot.name }, trust, profileWrites: false });

const outOfReach = (error: unknown) => error instanceof DeviceLinkError && (error.status === 503 || error.status === 504);

interface CarriedThread { bot?: HostedBot; plain?: boolean; kept?: true; learn(limits: Partial<BotLimits>): void }

export function createPersonas({ link, store, ownerNow, movedOut, skills, mcp, drainQueue }: PersonasDeps, hosted: (threadId: string) => CarriedThread | undefined, startedFrom: (threadId: string) => string | undefined) {
  const deviceName = (id: string) => link.devices().find((device) => device.id === id)?.name ?? id;
  const away = (id: string) => whyNotOnline(link.devices().find((device) => device.id === id) ?? { name: id }).replace(/\.$/, "");
  const ownerOf = (bot: HostedBot) => ownerNow(bot.botId) ?? bot.ownerDeviceId;
  const thisTurn = new Map<string, TurnPersona>();
  const reading = new Set<string>();
  const readAhead = new Map<string, PersonaRead>();

  function livesElsewhere(threadId: string): HostedBot | undefined {
    const record = hosted(threadId);
    return record?.plain ? undefined : record?.bot;
  }

  function ownBot(botId: string): BotRecord {
    const bot = store.ownBot(botId);
    const gone = bot ? null : movedOut.get(botId);
    if (gone) throw new DeviceLinkError(409, livesOn(gone, deviceName(gone.to)));
    if (!bot) throw new DeviceLinkError(404, "That bot is no longer on its device.");
    const moved = botMoveRefusal(bot);
    if (moved) throw new DeviceLinkError(409, moved);
    return bot;
  }

  link.handle(saveForPersona, async ({ botId, body, trust }) => {
    const bot = ownBot(botId);
    if (bot.memoryEnabled === false) throw new DeviceLinkError(403, "Memory is turned off for this bot.");
    return memoryUpdate(hostedTurn(bot, trust), body);
  });

  link.handle(recallForPersona, async ({ botId, ask }) => {
    const bot = ownBot(botId);
    if (bot.memoryEnabled === false) throw new DeviceLinkError(403, "Memory is turned off for this bot.");
    return memoryRecall(hostedTurn(bot, { from: "person" }), ask);
  });

  const openedIn = (bot: BotRecord, threadId: string) => startedFrom(threadId) ?? bot.threadId;

  link.handle(readForThread, async ({ botId, threadId, name, file }) => {
    const bot = ownBot(botId), named = threadSkills(bot.id, threadId);
    if (!named.includes(name)) throw new DeviceLinkError(404, `That thread was not opened with a skill named "${name}".`);
    const read = await skills.readSkillTool(bot, openedIn(bot, threadId), { name, file }, named);
    return read.isError || file ? read : { text: `${read.text}\n\nThat folder is on ${link.name}, not on the device you run on: open a page with read_skill and file, and run a script it names there with run_command.` };
  });

  link.handle(readPersona, async ({ botId, threadId }) => {
    const bot = ownBot(botId);
    let room = SKILLS_MAX_CHARS;
    const enabled = skills.listBotSkills(bot).filter((skill) => skill.enabled).flatMap((skill) => {
      const text = skills.readBotSkillFile(bot, skill.name);
      if (text === null || text.length > room) return [];
      room -= text.length;
      return [{ name: skill.name, text }];
    });
    const inPrompt = new Set(bot.threadsUse === "bot" ? enabled.map((skill) => skill.name) : []);
    return {
      threadSkills: skills.namedSkills(bot, openedIn(bot, threadId), threadSkills(bot.id, threadId)).filter((skill) => !inPrompt.has(skill.name)),
      name: bot.name, persona: botPersona(bot), soul: bot.soul ?? "", memory: bot.memoryEnabled === false ? "" : memoryProjection(hostedTurn(bot, { from: "person" }), { tools: true }), skills: enabled,
      mcp: Object.fromEntries(Object.entries(await mcp(bot, threadId)).filter((entry): entry is [string, RemoteMcpSpec] => "url" in entry[1])),
      mcpServersOff: bot.mcpServersOff ?? [], threadsUse: bot.threadsUse,
      apps: appsOf(bot), toolScope: bot.toolScope ?? null, computer: bot.computer ?? null, approvals: readOnlyOf(bot) ?? null,
    };
  });

  function shown(owner: string, { name, persona, soul, memory, skills: enabled, threadSkills: named, mcp, mcpServersOff, threadsUse }: ReadPersona): TurnPersona {
    return {
      name, mcp, mcpServersOff, threadsUse, threadSkills: threadSkillsBlock(named.map((skill) => ({ ...skill, uses: 0 }))), threadSkillNames: named.map((skill) => skill.name),
      persona: `${persona} This thread runs on this device for you; you live on ${owner}.`,
      soul,
      memory: memory ? `${memory}\n\nYour memory lives on ${owner}: when it is offline, memory_update reports a fact as not saved, so put it in your result instead.` : "",
      skills: enabled.length ? `\n\nYour skills (from ${owner}). If one fits the task, follow it:\n${enabled.map((skill) => `<skill name=${JSON.stringify(skill.name)}>\n${skill.text.trim()}\n</skill>`).join("\n")}` : "",
    };
  }

  const unreadable = (ownerId: string, error: DeviceLinkError) => {
    const why = outOfReach(error) ? away(ownerId) : `${deviceName(ownerId)} refused it: ${error.message.replace(/\.$/, "")}`;
    return Object.assign(new Error(`the bot's instructions and memory can't be read: ${why}`), { status: 409 });
  };

  const readNow = (bot: HostedBot, threadId: string): PersonaRead => link.call(ownerOf(bot), readPersona, { botId: bot.botId, threadId });

  async function tryRead(bot: HostedBot, threadId: string): Promise<{ personaRead: PersonaRead; tryLater: boolean }> {
    const personaRead = readNow(bot, threadId);
    return { personaRead, tryLater: await personaRead.then(() => false, outOfReach) };
  }

  async function readToOpen(threadId: string) {
    const bot = livesElsewhere(threadId);
    return bot && tryRead(bot, threadId);
  }

  async function readForQueue(threadId: string, bot: HostedBot): Promise<void> {
    reading.add(threadId);
    const { personaRead, tryLater } = await tryRead(bot, threadId);
    reading.delete(threadId);
    if (tryLater) return;
    readAhead.set(threadId, personaRead);
    drainQueue();
    readAhead.delete(threadId);
  }

  function queueWaitsForRead(threadId: string): boolean {
    const bot = livesElsewhere(threadId);
    if (!bot || readAhead.has(threadId)) return false;
    if (!reading.has(threadId)) void readForQueue(threadId, bot);
    return true;
  }

  function ownerOffline(threadId: string): boolean {
    const bot = livesElsewhere(threadId), owner = bot && ownerOf(bot);
    return link.devices().some((device) => device.id === owner && !device.online);
  }

  const outlivedItsBot = (record: CarriedThread, error: DeviceLinkError) => record.kept && error.status === 404;

  function assertOwnerOnline(threadId: string): void {
    const record = hosted(threadId);
    if (!record?.bot || record.plain) return;
    const owner = ownerOf(record.bot), device = onlineDevice(link, owner);
    if (device instanceof DeviceLinkError && !outlivedItsBot(record, device)) throw unreadable(owner, device);
  }

  async function read(threadId: string, ahead?: PersonaRead): Promise<void> {
    const record = hosted(threadId);
    if (!record?.bot || record.plain) return;
    const owner = ownerOf(record.bot);
    try {
      const { apps, toolScope, computer, approvals, ...persona } = await (ahead ?? readNow(record.bot, threadId));
      thisTurn.set(threadId, shown(deviceName(owner), persona));
      record.learn({ apps, ...(toolScope === undefined ? {} : { toolScope: toolScope ?? undefined }), ...(computer === undefined ? {} : { computer: computer ?? undefined }), ...(approvals === undefined ? {} : { approvals: approvals ?? undefined }) });
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (!outlivedItsBot(record, error)) throw unreadable(owner, error);
      thisTurn.delete(threadId);
      record.learn(UNKNOWN_LIMITS);
    }
  }

  function of(threadId: string): TurnPersona | undefined {
    const record = hosted(threadId);
    if (!record?.bot) return undefined;
    return record.plain ? PLAIN : thisTurn.get(threadId);
  }

  async function readThreadSkill(threadId: string, { name, file }: SkillRequest): Promise<{ text: string; isError?: true } | undefined> {
    const record = hosted(threadId);
    if (!record?.bot || !name || !of(threadId)?.threadSkillNames.includes(name)) return undefined;
    const ownerId = ownerOf(record.bot);
    try {
      return await link.call(ownerId, readForThread, { botId: record.bot.botId, threadId, name, file });
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      return { text: `The skill "${name}" lives on ${deviceName(ownerId)} and can't be read now: ${outOfReach(error) ? away(ownerId) : error.message}`, isError: true };
    }
  }

  const memoryRoutes = (scope: { threadId: string; trust(): WriteTrust; readBody(): Promise<Record<string, unknown>> }): RouteHandler =>
    async ({ res, url, path, method, json }) => {
      const record = hosted(scope.threadId);
      const recall = method === "GET" && path === "/api/internal/memory/recall";
      if (!record?.bot || !(recall || (method === "POST" && path === "/api/internal/memory"))) return PASS;
      if (record.plain) return json(res, 400, { error: "A plain thread keeps no memory. Put this in your result instead." });
      const ownerId = ownerOf(record.bot), owner = deviceName(ownerId);
      try {
        if (recall) {
          const limit = url.searchParams.get("limit");
          const ask = { ...Object.fromEntries((["query", "path", "within"] as const).flatMap((key) => url.searchParams.get(key) ? [[key, url.searchParams.get(key)!]] : [])), ...(limit ? { limit: Number(limit) } : {}) };
          const found = await link.call(ownerId, recallForPersona, { botId: record.bot.botId, ask });
          return json(res, found.isError ? 400 : 200, found.isError ? { error: found.text } : { text: found.text });
        }
        const result = await link.call(ownerId, saveForPersona, { botId: record.bot.botId, body: await scope.readBody(), trust: scope.trust() });
        return json(res, statusOf(result), result);
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        const why = outOfReach(error) ? `your memory lives on ${owner}, and ${away(ownerId)}` : `${owner} refused it: ${error.message}`;
        return json(res, 502, { error: `Not done: ${why.replace(/\.$/, "")}. Put this in your result instead.` });
      }
    };

  return { readToOpen, queueWaitsForRead, readAhead: (threadId: string) => readAhead.get(threadId), ownerOffline, assertOwnerOnline, read, of, readThreadSkill, memoryRoutes };
}
