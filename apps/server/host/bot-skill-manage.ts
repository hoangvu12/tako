import type { ServerResponse } from "node:http";
import { z } from "zod";

import type { SkillListing } from "../../../packages/shared/app-skills.ts";
import type { SkillsChange, SkillUndoStep } from "../../../packages/shared/skills-change.ts";
import { skillsFromLink } from "../app-skills/from-link.ts";
import { addOwnSkill, hash, ownSkill, ownSkillText, removeOwnSkill, putBackOwnSkill, skillTextSchema, waitsFor, whyNotPutBack, type NewSkill, type OwnSkill } from "../app-skills/own-skills.ts";
import { mayHaveGoneThrough } from "../device-bots/answers.ts";
import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute, type LinkRoute } from "../device-link/route.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import { BOT_SKILLS_PATH } from "../drivers/agents-skill-tools.ts";
import type { json as sendJson } from "../harness/http.ts";
import { namesTeammate, reachRefusal, resolveTeammate, type RosterMember } from "../peer-roster.ts";
import { PASS } from "../routes/table.ts";
import type { AppSkillsHost } from "./app-skills.ts";
import type { BotRecord } from "../store.ts";

type SkillTarget<T> = { ok: true; target: T } | { ok: false; status: number; error: string };

export function skillTarget<T extends RosterMember>(bots: readonly T[], sender: T, raw: string | undefined): SkillTarget<T> {
  if (raw === undefined || namesTeammate(sender, raw)) return { ok: true, target: sender };
  const resolved = resolveTeammate(bots, sender, raw);
  if ("error" in resolved) return { ok: false, status: 404, error: resolved.error };
  const target = bots.find((bot) => bot.id === resolved.id);
  if (!target) return { ok: false, status: 404, error: "No such bot: call list_bots and copy its id." };
  const unreachable = reachRefusal(sender, target);
  if (unreachable) return { ok: false, status: 403, error: unreachable.replace("nothing was sent", "nothing was changed") };
  return { ok: true, target };
}

const names = z.array(z.string().min(1).max(200)).max(500);
const bodySchema = z.strictObject({
  action: z.enum(["list", "add", "enable", "disable", "remove"]),
  skills: names.min(1).transform((all) => all.map((name) => name.trim().replace(/^\//, "").toLowerCase())).optional(),
  bots: names.min(1).optional(),
  source: z.string().min(1).max(2_000).optional(),
  skillMd: z.string().min(1).optional(),
});
type Body = z.output<typeof bodySchema>;

const askerSchema = z.object({
  id: z.string().min(1), name: z.string(), chiefOfStaff: z.boolean().optional(),
  peers: z.array(z.string()).optional(),
});
const refusedSchema = z.object({ error: z.string() });
type Refused = z.output<typeof refusedSchema>;

const newSkillSchema = z.object({ text: skillTextSchema, source: z.string(), foundBy: z.string().optional(), trusted: z.boolean().optional() });
const stepAt = z.object({ name: z.string(), botId: z.string(), device: z.string() });
const undoStepSchema = z.union([
  stepAt.extend({ step: z.enum(["added", "removed"]), revision: hash }),
  stepAt.extend({ step: z.literal("switch"), was: z.boolean() }),
]);
const orderSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("add"), skill: newSkillSchema }),
  z.object({ do: z.literal("switch"), name: z.string().min(1), on: z.boolean(), copy: newSkillSchema.optional() }),
  z.object({ do: z.literal("remove"), name: z.string().min(1) }),
  z.object({ do: z.literal("undo"), steps: z.array(undoStepSchema) }),
]);
type Order = z.output<typeof orderSchema>;
const changedSchema = z.object({ name: z.string(), readFirst: z.string().optional(), undo: z.array(undoStepSchema) });
type Changed = z.output<typeof changedSchema>;

const changeThere = linkRoute("bot-skill-change", z.object({ botId: z.string().min(1), from: askerSchema, order: orderSchema }), z.union([changedSchema, refusedSchema]));
const listThere = linkRoute("bot-skill-list", z.object({ botId: z.string().min(1), from: askerSchema, named: z.array(z.string()).optional() }), z.union([z.object({ text: z.string() }), refusedSchema]));
const LINK_TIMEOUT_MS = 10_000;

type Member = RosterMember & { owner: string; device: string };
type Answer = { status: number; body: { text: string } | Refused; change?: SkillsChange };

const SHORT_DESCRIPTION = 90;
const say = (text: string, change?: SkillsChange): Answer => ({ status: 200, body: { text }, ...(change?.undo.length ? { change } : {}) });
const refuse = (status: number, error: string): Answer => ({ status, body: { error } });
const isRefused = (value: object): value is Refused => "error" in value;
const listed = (words: readonly string[]) => new Intl.ListFormat("en").format([...new Set(words)]);
const short = (text: string) => (text.length > SHORT_DESCRIPTION ? `${text.slice(0, SHORT_DESCRIPTION - 1).trimEnd()}…` : text);
const readFirst = (skill: OwnSkill) => `${skill.name} (${skill.warnings.join("; ") || "changed outside the app"})`;
const readFirstLine = (flagged: readonly string[]) =>
  (flagged.length ? ` ${listed(flagged)}: flagged, so it is not used until the person has read it on the bot's Skills page. Tell them.` : "");

export function createBotSkillManage(deps: {
  link: Pick<DeviceLink, "id" | "name" | "devices" | "call" | "handle">;
  botsHere(): readonly BotRecord[];
  everyBot(): Promise<{ members: readonly Member[]; incomplete?: string }>;
  ownerControl(botId: string, threadId: string, writesInstructions?: boolean): string | null;
  requestMessageId(threadId: string): string | undefined;
  personsWords(threadId: string): readonly string[];
  tell(bot: BotRecord, threadId: string, change: SkillsChange): void;
  skills: Pick<AppSkillsHost, "everySkill" | "takeInFolderSkills" | "setBotSkillEnabled">;
}) {
  const { link, skills: host } = deps;
  const askedInMessage = new Map<string, string | undefined>();
  const question = (threadId: string, botId: string, name: string) => `${threadId} ${botId} ${name}`;

  function botHere(from: RosterMember, botId: string): BotRecord | Refused {
    const bot = deps.botsHere().find((one) => one.id === botId);
    if (!bot) return { error: `That bot doesn't run on ${link.name} now, so nothing was changed.` };
    const allowed = skillTarget<RosterMember>([bot], from, botId);
    return allowed.ok ? bot : { error: allowed.error };
  }

  const at = (bot: BotRecord, name: string) => ({ name, botId: bot.id, device: link.id });
  const isOn = (bot: BotRecord, name: string): boolean | undefined => {
    const own = ownSkill(bot.id, name);
    return own ? !own.off : host.everySkill(bot).find((skill) => skill.project && skill.name === name)?.enabled;
  };

  function addHere(bot: BotRecord, skill: NewSkill): Changed | Refused {
    const placed = addOwnSkill(bot.id, skill);
    if (isRefused(placed)) return placed;
    const { name, revision, off } = placed.skill, flagged = waitsFor(placed.skill) === "read" ? { readFirst: readFirst(placed.skill) } : {};
    if (placed.added) return { name, undo: [{ ...at(bot, name), step: "added", revision }], ...flagged };
    return off && !skill.foundBy ? switchHere(bot, name, true) : { name, undo: [], ...flagged };
  }

  function switchHere(bot: BotRecord, name: string, on: boolean): Changed | Refused {
    const own = ownSkill(bot.id, name), was = isOn(bot, name);
    if (was === undefined) return { error: `${bot.name} has no skill named "${name}".` };
    if (on && own && waitsFor(own) === "read") return { error: `Nothing was switched on.${readFirstLine([readFirst(own)])}` };
    const switched = host.setBotSkillEnabled(bot, name, on);
    return isRefused(switched) ? switched : { name, undo: was === on ? [] : [{ ...at(bot, name), step: "switch", was }] };
  }

  function removeHere(bot: BotRecord, name: string): Changed | Refused {
    const removed = removeOwnSkill(bot.id, name);
    return isRefused(removed) ? { error: `${bot.name} has no skill of its own named "${name}".` } : { name, undo: [{ ...at(bot, name), step: "removed", revision: removed.revision }] };
  }

  function whyNotUndone(bot: BotRecord, step: SkillUndoStep): Refused | null {
    const held = ownSkill(bot.id, step.name);
    if (step.step === "added") return held && held.revision !== step.revision ? { error: UNDO_STALE } : null;
    if (step.step === "removed") return held?.revision === step.revision ? null : whyNotPutBack(bot.id, step.name, step.revision, "removed");
    return null;
  }

  function undoHere(bot: BotRecord, steps: readonly SkillUndoStep[]): Changed | Refused {
    const refused = steps.map((step) => whyNotUndone(bot, step)).find((why) => why !== null);
    if (refused) return refused;
    for (const step of steps) {
      const held = ownSkill(bot.id, step.name);
      if (step.step === "added" && held) removeOwnSkill(bot.id, step.name);
      if (step.step === "removed" && !held) putBackOwnSkill(bot.id, step.name, step.revision, "removed");
      if (step.step === "switch" && isOn(bot, step.name) !== undefined) host.setBotSkillEnabled(bot, step.name, step.was);
    }
    return { name: "", undo: [] };
  }

  function carryOut(from: RosterMember, botId: string, order: Order): Changed | Refused {
    const bot = botHere(from, botId);
    if (isRefused(bot)) return bot;
    host.takeInFolderSkills(bot);
    if (order.do === "add") return addHere(bot, order.skill);
    if (order.do === "remove") return removeHere(bot, order.name);
    if (order.do === "undo") return undoHere(bot, order.steps);
    return order.on && order.copy && isOn(bot, order.name) === undefined ? addHere(bot, order.copy) : switchHere(bot, order.name, order.on);
  }

  const WAITS: Record<NonNullable<SkillListing["waiting"]>, string> = { read: "the person has to read it first", ask: "found by a bot, waits for the person's yes" };
  function listHere(from: RosterMember, botId: string, named: readonly string[] | undefined): { text: string } | Refused {
    const bot = botHere(from, botId);
    if (isRefused(bot)) return bot;
    host.takeInFolderSkills(bot);
    const all = host.everySkill(bot), missing = named?.filter((name) => !all.some((skill) => skill.name === name)) ?? [];
    if (missing.length) return { error: `${bot.name} has no skill named ${listed(missing.map((name) => `"${name}"`))}.` };
    const line = (skill: SkillListing) => {
      const facts = [skill.enabled ? "on" : "off", ...(skill.waiting ? [WAITS[skill.waiting]] : []), ...(skill.project ? ["from its project's folder"] : []),
        ...(skill.personOnly ? [`only the person starts it, with /${skill.name}`] : [])];
      return `- ${skill.name} (${facts.join("; ")}): ${short(skill.description)}`;
    };
    const shown = named ? all.filter((skill) => named.includes(skill.name)) : all;
    return { text: [
      shown.length ? `${bot.name}'s own skills:\n${shown.map(line).join("\n")}` : `${bot.name} has no skills of its own yet.`,
      ...(named ? shown.filter((skill) => !skill.project).map(({ name }) => `${name}, its text:\n${ownSkillText(bot.id, name)?.skillMd ?? "can't be read now."}`) : []),
    ].join("\n\n") };
  }

  link.handle(changeThere, async ({ botId, from, order }) => carryOut(from, botId, order));
  link.handle(listThere, async ({ botId, from, named }) => listHere(from, botId, named));

  async function askThere<In extends z.ZodType, Out extends z.ZodType<object>>(target: Member, route: LinkRoute<In, Out>, input: z.input<In>): Promise<z.output<Out> | Refused> {
    const device = link.devices().find((one) => one.id === target.owner) ?? { name: target.device, online: false };
    const unchanged = `${target.name} runs there, so nothing was changed for it.`;
    if (!device.online) return { error: `${whyNotOnline(device)} ${unchanged}` };
    try {
      return await link.call(target.owner, route, input, { timeoutMs: LINK_TIMEOUT_MS });
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (error.status === 503) return { error: `${error.message} ${unchanged}` };
      return { error: error.status === 504 ? mayHaveGoneThrough(device.name) : `${device.name}: ${error.message}` };
    }
  }
  const send = async (sender: RosterMember, target: Member, order: Order): Promise<Changed | Refused> => (target.owner === link.id
    ? carryOut(sender, target.id, order)
    : askThere(target, changeThere, { botId: target.id, from: askerSchema.parse(sender), order }));

  async function sendAll(sender: Member, targets: readonly Member[], orders: readonly Order[]) {
    const done: Changed[] = [], failed: string[] = [];
    for (const target of targets) {
      for (const order of orders) {
        const answer = await send(sender, target, order);
        if (isRefused(answer)) failed.push(answer.error);
        else done.push(answer);
      }
    }
    return { done, failed: [...new Set(failed)], undo: done.flatMap((one) => one.undo), flagged: done.flatMap((one) => one.readFirst ?? []) };
  }

  async function whom(sender: Member, bots: readonly string[] | undefined): Promise<Member[] | Answer> {
    if (bots === undefined) return [sender];
    const { members, incomplete } = await deps.everyBot(), targets: Member[] = [];
    for (const bot of bots) {
      const found = skillTarget(members, sender, bot);
      if (!found.ok) return refuse(found.status, found.status === 404 && incomplete ? `${found.error} ${incomplete}.` : found.error);
      targets.push(found.target);
    }
    return targets;
  }

  async function list(sender: Member, targets: readonly Member[], named: readonly string[] | undefined): Promise<Answer> {
    const answers = await Promise.all(targets.map((target) => (target.owner === link.id ? listHere(sender, target.id, named)
      : askThere(target, listThere, { botId: target.id, from: askerSchema.parse(sender), ...(named ? { named: [...named] } : {}) }))));
    const words = answers.map((answer) => (isRefused(answer) ? answer.error : answer.text)).join("\n\n");
    return answers.every(isRefused) ? refuse(404, words) : say(words);
  }

  const typedByPerson = (threadId: string, address: string) => {
    const bare = address.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
    return bare.length > 2 && deps.personsWords(threadId).some((words) => words.includes(bare));
  };
  async function add(sender: Member, targets: readonly Member[], threadId: string, { source, skillMd }: Body): Promise<Answer> {
    const theirs = !source || (typedByPerson(threadId, source) && !deps.ownerControl(sender.id, threadId, true));
    const found: NewSkill[] | Refused = source ? await skillsFromLink(source) : [{ text: { skillMd: skillMd!, files: [] }, source: `bot:${sender.id}` }];
    if (isRefused(found)) return refuse(400, `That skill could not be added: ${found.error}`);
    const { done, failed, undo, flagged } = await sendAll(sender, targets, found.map(({ text, source: from }) => ({
      do: "add", skill: { text: { skillMd: text.skillMd, files: [...text.files] }, source: from, ...(theirs ? {} : { foundBy: sender.id }) },
    })));
    if (!done.length) return refuse(400, `That skill could not be added: ${failed.join(" ")}`);
    const added = [...new Set(done.map((one) => one.name))], bots = targets.map((bot) => bot.name), change: SkillsChange = { did: "add", skills: added, bots, undo };
    if (!theirs) {
      for (const { name, botId } of undo) askedInMessage.set(question(threadId, botId, name), deps.requestMessageId(threadId));
      return say([`Added ${listed(added)} for ${listed(bots)}, not in use yet: the person has not asked for this one. Ask them in one line whether to switch it on, and enable it after their yes.${readFirstLine(flagged)}`, ...failed].join("\n"), change);
    }
    return say([`Added ${listed(added)}; on for ${listed(bots)}, from the next turn. ${shownInChat(undo)}${readFirstLine(flagged)}`, ...failed].join("\n"), change);
  }
  const shownInChat = (undo: readonly SkillUndoStep[]) => (undo.length ? "The chat shows it with Undo; tell the person in one line." : "Nothing had to change.");

  function copyOf(sender: Member, name: string): { copy?: NewSkill & z.output<typeof newSkillSchema> } {
    const own = ownSkill(sender.id, name), text = own && !waitsFor(own) ? ownSkillText(sender.id, name) : null;
    return text ? { copy: { text: { skillMd: text.skillMd, files: [...text.files] }, source: own!.source, trusted: true } } : {};
  }
  async function switchSkills(sender: Member, targets: readonly Member[], threadId: string, named: readonly string[], on: boolean): Promise<Answer> {
    const asked = targets.flatMap((target) => named.map((name) => ({ name, key: question(threadId, target.id, name) })));
    const unasked = on ? asked.filter(({ key }) => askedInMessage.has(key) && askedInMessage.get(key) === deps.requestMessageId(threadId)) : [];
    if (unasked.length) return refuse(409, `The person has not said yes to ${listed(unasked.map(({ name }) => name))} yet. Ask them; enable it after their answer.`);
    const { done, failed, undo } = await sendAll(sender, targets, named.map((name) => ({ do: "switch", name, on, ...(on ? copyOf(sender, name) : {}) })));
    if (!done.length) return refuse(409, failed.join(" "));
    const skills = [...new Set(done.map((one) => one.name))], bots = targets.map((bot) => bot.name);
    return say([`${listed(skills)} ${skills.length > 1 ? "are" : "is"} now ${on ? "on" : "off"} for ${listed(bots)}. ${shownInChat(undo)}`, ...failed].join("\n"), { did: on ? "enable" : "disable", skills, bots, undo });
  }

  async function remove(sender: Member, targets: readonly Member[], named: readonly string[]): Promise<Answer> {
    const { done, failed, undo } = await sendAll(sender, targets, named.map((name) => ({ do: "remove", name })));
    if (!done.length) return refuse(404, failed.join(" "));
    const skills = [...new Set(done.map((one) => one.name))], bots = targets.map((bot) => bot.name);
    return say([`Removed ${listed(skills)} from ${listed(bots)}. ${shownInChat(undo)}`, ...failed].join("\n"), { did: "remove", skills, bots, undo });
  }

  const incomplete = ({ action, skills, source, skillMd }: Body): string | null =>
    ["enable", "disable", "remove"].includes(action) && !skills ? `${action} needs skills, the names.`
      : action === "add" && Boolean(source) === Boolean(skillMd) ? "add needs source, a link, or skill_md, the text." : null;
  const writesInstructions = ({ action, source }: Body) => action === "enable" || action === "remove" || (action === "add" && !source);

  return {
    async undo(botId: string, change: SkillsChange): Promise<Refused | null> {
      const sender = deps.botsHere().find((bot) => bot.id === botId), steps = z.array(undoStepSchema).safeParse(change.undo);
      if (!sender || !steps.success) return { error: UNDO_STALE };
      const { members } = await deps.everyBot(), orders: Array<{ target: Member; steps: SkillUndoStep[] }> = [];
      for (const target of new Set(steps.data.map((step) => step.botId))) {
        const its = steps.data.filter((step) => step.botId === target);
        const member = members.find((one) => one.id === target), deviceId = member?.owner ?? its[0]!.device, device = link.devices().find((one) => one.id === deviceId);
        const answers = deviceId === link.id || device?.online === true, botIsGone = !member && (answers || !device);
        if (botIsGone) continue;
        if (!member || !answers) return { error: `${whyNotOnline(device ?? { name: member!.device })} ${member?.name ?? "One of the bots"} runs there, so nothing was undone.` };
        orders.push({ target: member, steps: its.toReversed() });
      }
      const othersFirst = orders.sort((a, b) => Number(a.target.owner === link.id) - Number(b.target.owner === link.id));
      for (const { target, steps: its } of othersFirst) {
        const undone = await send(sender, target, { do: "undo", steps: its });
        if (isRefused(undone)) return undone;
      }
      return null;
    },

    async internal(ctx: {
      method: string; path: string; res: ServerResponse; json: typeof sendJson; botId: string; threadId: string; readBody: () => Promise<unknown>;
    }): Promise<typeof PASS | void> {
      if (ctx.path !== BOT_SKILLS_PATH) return PASS;
      if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
      const parsed = bodySchema.safeParse(await ctx.readBody());
      const wrong = parsed.success ? incomplete(parsed.data) : "manage_bot_skills needs action: list, add, enable, disable or remove; skills and bots are lists of names.";
      if (!parsed.success || wrong) return ctx.json(ctx.res, 400, { error: wrong });
      const body = parsed.data, bot = deps.botsHere().find((one) => one.id === ctx.botId);
      if (!bot) return ctx.json(ctx.res, 404, { error: "No such bot: call list_bots and copy its id." });
      const refused = deps.ownerControl(bot.id, ctx.threadId, writesInstructions(body));
      if (refused) return ctx.json(ctx.res, 403, { error: refused });
      const sender: Member = { ...bot, owner: link.id, device: link.name }, targets = await whom(sender, body.bots);
      const answer = !Array.isArray(targets) ? targets : await ({
        list: () => list(sender, targets, body.skills), add: () => add(sender, targets, ctx.threadId, body), remove: () => remove(sender, targets, body.skills!),
        enable: () => switchSkills(sender, targets, ctx.threadId, body.skills!, true), disable: () => switchSkills(sender, targets, ctx.threadId, body.skills!, false),
      })[body.action]();
      if (answer.change) deps.tell(bot, ctx.threadId, answer.change);
      return ctx.json(ctx.res, answer.status, answer.body);
    },
  };
}
