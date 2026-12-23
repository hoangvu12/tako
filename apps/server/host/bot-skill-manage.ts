import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import { z } from "zod";

import { mayHaveGoneThrough } from "../device-bots/answers.ts";
import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { BOT_SKILLS_PATH } from "../drivers/agents-skill-tools.ts";
import type { json as sendJson } from "../harness/http.ts";
import { canManage, namesTeammate, reachRefusal, resolveTeammate, type RosterMember } from "../peer-roster.ts";
import { PASS } from "../routes/table.ts";
import { skillCurator } from "../skill-curator.ts";
import { installSkill, listSkills, parseSkillMd, readSkillFile, setSkillEnabled, type SkillListing } from "../skills.ts";

export type SkillTarget<T> = { ok: true; target: T } | { ok: false; status: number; error: string };

export function skillTarget<T extends RosterMember>(bots: readonly T[], sender: T, raw: string | undefined): SkillTarget<T> {
  if (raw === undefined || namesTeammate(sender, raw)) return { ok: true, target: sender };
  const resolved = resolveTeammate(bots, sender, raw);
  if ("error" in resolved) return { ok: false, status: 404, error: resolved.error };
  const target = bots.find((bot) => bot.id === resolved.id);
  if (!target) return { ok: false, status: 404, error: "No such bot: call list_bots and copy its id." };
  const unreachable = reachRefusal(sender, target);
  if (unreachable) return { ok: false, status: 403, error: unreachable.replace("nothing was sent", "nothing was changed") };
  if (!canManage(sender, target)) return { ok: false, status: 403, error: `${target.name} belongs to someone else, so its skills are theirs to change. Nothing was changed.` };
  return { ok: true, target };
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list"), forBotId: z.string().min(1).max(200).optional() }).strict(),
  z.object({
    action: z.literal("install"),
    forBotId: z.string().min(1).max(200).optional(),
    skillMd: z.string().min(1).optional(),
    ownSkill: z.string().min(1).max(64).optional(),
  }).strict().refine((body) => (body.skillMd === undefined) !== (body.ownSkill === undefined)),
  z.object({ action: z.enum(["enable", "disable"]), forBotId: z.string().min(1).max(200).optional(), name: z.string().min(1).max(64) }).strict(),
]);

type ListedSkill = SkillListing & { origin?: string };
type Answer = { status: number; body: { text: string } | { error: string } };

const skillName = z.string().min(1).max(64);
const changeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("install"), skillMd: z.string().min(1) }),
  z.object({ action: z.enum(["enable", "disable"]), name: skillName }),
]);
const askerSchema = z.object({
  id: z.string().min(1), name: z.string(), chiefOfStaff: z.boolean().optional(), createdBy: z.string().optional(), reportsTo: z.string().optional(),
  peers: z.array(z.string()).optional(), visibility: z.unknown().optional(),
});
const answerSchema = z.object({ status: z.number().int(), body: z.union([z.object({ text: z.string() }), z.object({ error: z.string() })]) });
const botSkillsThere = linkRoute("bot-skills", z.object({ botId: z.string().min(1), from: askerSchema, change: changeSchema }), answerSchema);
const LINK_TIMEOUT_MS = 10_000;

const say = (text: string): Answer => ({ status: 200, body: { text } });
const refuse = (status: number, error: string): Answer => ({ status, body: { error } });
const line = (skill: ListedSkill, own: boolean) => `${skill.name} (${skill.enabled ? "on" : "off"}${own ? "" : `, ${skill.origin ?? "library"}`}): ${skill.description}`;

const personMustReadFirst = (skill: SkillListing) => skill.warnings.some((warning) => !warning.startsWith("skipped supporting file"));

export function createBotSkillManage<T extends RosterMember>(deps: {
  link: Pick<DeviceLink, "id" | "name" | "devices" | "call" | "handle">;
  botsHere(): readonly T[];
  everyBot(): Promise<{ members: readonly (RosterMember & { owner: string; device: string })[]; incomplete?: string }>;
  ownerControl(botId: string, threadId: string, writesInstructions?: boolean): string | null;
  skills(bot: T): ListedSkill[];
  switchSkill(bot: T, name: string, enabled: boolean): SkillListing | { error: string };
}) {
  const { link } = deps;

  function changeHere(from: RosterMember, botId: string, change: z.output<typeof changeSchema>): Answer {
    const target = deps.botsHere().find((bot) => bot.id === botId);
    if (!target) return refuse(404, `That bot doesn't run on ${link.name} now, so nothing was changed.`);
    const allowed = skillTarget<RosterMember>([target], from, botId);
    if (!allowed.ok) return refuse(allowed.status, allowed.error);

    if (change.action === "list") {
      const skills = deps.skills(target);
      const own = new Set(listSkills(target.id).map((skill) => skill.name));
      return say(skills.length ? `${target.name}'s skills:\n${skills.map((skill) => line(skill, own.has(skill.name))).join("\n")}` : `${target.name} has no skills yet.`);
    }
    if (change.action !== "install") {
      const listed = deps.skills(target).find((skill) => skill.name === change.name);
      if (change.action === "enable" && listed?.origin === "imported" && !listed.enabled && listed.warnings.length) {
        return refuse(409, `${change.name} was flagged when it was brought in (${listed.warnings.join("; ")}). The person can read it and switch it on in ${target.name}'s Skills settings. Tell them.`);
      }
      const result = deps.switchSkill(target, change.name, change.action === "enable");
      return "error" in result ? refuse(409, result.error) : say(`${change.name} is now ${result.enabled ? "on" : "off"} for ${target.name}. Tell the person in one line.`);
    }

    const skill = parseSkillMd(change.skillMd);
    if ("error" in skill) return refuse(400, `That SKILL.md is not valid: ${skill.error}`);
    const existing = listSkills(target.id).find((one) => one.name === skill.name);
    const sameText = existing?.sha256 === createHash("sha256").update(change.skillMd).digest("hex");
    if (existing && !sameText) return refuse(409, `${target.name} already has a different skill named "${skill.name}". Choose another name, or ask the person to remove the old one.`);
    const installed = existing ?? installSkill(target.id, `bot:${from.id}`, [{ path: "SKILL.md", content: change.skillMd }]);
    if ("error" in installed) return refuse(409, installed.error);
    if (personMustReadFirst(installed)) {
      return say(`Added ${skill.name} to ${target.name}, but left it off: its text was flagged (${installed.warnings.join("; ")}). The person can read it and switch it on in ${target.name}'s Skills settings. Tell them.`);
    }
    const enabled = installed.enabled ? installed : setSkillEnabled(target.id, skill.name, true);
    if ("error" in enabled) return refuse(409, enabled.error);
    skillCurator.restore(target.id, skill.name);
    return say(`Added ${skill.name} to ${target.name} and switched it on; it loads from ${target.name}'s next turn. Tell the person in one line.`);
  }

  link.handle(botSkillsThere, async ({ botId, from, change }) => changeHere(from, botId, change));

  async function changeThere(from: RosterMember, target: { id: string; name: string; owner: string; device: string }, change: z.output<typeof changeSchema>): Promise<Answer> {
    const device = link.devices().find((one) => one.id === target.owner) ?? { name: target.device, online: false };
    const unchanged = `${target.name} runs there, so nothing was changed.`;
    if (!device.online) return refuse(503, `${whyNotOnline(device)} ${unchanged}`);
    try {
      return await link.call(target.owner, botSkillsThere, { botId: target.id, from: askerSchema.parse(from), change }, { timeoutMs: LINK_TIMEOUT_MS });
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (error.status === 404) return refuse(426, `${device.name} runs an older Takodachi that can't take this. ${unchanged} Update it there, then try again.`);
      if (error.status === 503) return refuse(503, `${error.message} ${unchanged}`);
      if (error.status === 504) return refuse(504, mayHaveGoneThrough(device.name));
      return refuse(error.status, `${device.name}: ${error.message}`);
    }
  }

  return {
    async internal(ctx: {
      method: string; path: string; res: ServerResponse; json: typeof sendJson; botId: string; threadId: string; readBody: () => Promise<unknown>;
    }): Promise<typeof PASS | void> {
      if (ctx.path !== BOT_SKILLS_PATH) return PASS;
      if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
      const parsed = bodySchema.safeParse(await ctx.readBody());
      if (!parsed.success) return ctx.json(ctx.res, 400, { error: "manage_bot_skills needs action; install takes skill_md or own_skill, enable and disable take name." });
      const body = parsed.data;
      const sender = deps.botsHere().find((bot) => bot.id === ctx.botId);
      if (!sender) return ctx.json(ctx.res, 404, { error: "No such bot: call list_bots and copy its id." });
      const refused = deps.ownerControl(sender.id, ctx.threadId, body.action === "install" || body.action === "enable");
      if (refused) return ctx.json(ctx.res, 403, { error: refused });
      const { members, incomplete } = body.forBotId === undefined ? { members: [] } : await deps.everyBot();
      const found = skillTarget(members, { ...sender, owner: link.id, device: link.name }, body.forBotId);
      if (!found.ok) return ctx.json(ctx.res, found.status, { error: found.status === 404 && incomplete ? `${found.error} ${incomplete}.` : found.error });

      let change: z.output<typeof changeSchema>;
      if (body.action === "install") {
        const skillMd = body.skillMd ?? readSkillFile(sender.id, body.ownSkill!);
        if (skillMd === null) return ctx.json(ctx.res, 404, { error: `You have no skill named "${body.ownSkill}" to copy.` });
        change = { action: "install", skillMd };
      } else change = body;
      const { target } = found;
      const answer = target.owner === link.id ? changeHere(sender, target.id, change) : await changeThere(sender, target, change);
      return ctx.json(ctx.res, answer.status, answer.body);
    },
  };
}
