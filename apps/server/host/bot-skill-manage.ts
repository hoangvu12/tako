import type { ServerResponse } from "node:http";
import { z } from "zod";

import { switchIsOn, type AppSkillWire, type ImportableSkill, type SkillOriginApp } from "../../../packages/shared/app-skills.ts";
import type { SkillsChange, SkillsChangeBots, SkillUndoStep } from "../../../packages/shared/skills-change.ts";
import { addSkillsFromLink } from "../app-skills/from-link.ts";
import type { SkillImport } from "../app-skills/import.ts";
import { addAppSkill, appSkill, appSkills, appSkillText, carriedSkill, carriedSkillSchema, acceptFoundSkill, putBackAppSkill, removeAppSkill, setEveryBot, takeInSkill, waitsFor, whyNotPutBack, type AppSkill, type CarriedSkill } from "../app-skills/list.ts";
import { mayHaveGoneThrough } from "../device-bots/answers.ts";
import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import { BOT_SKILLS_PATH } from "../drivers/agents-skill-tools.ts";
import type { json as sendJson } from "../harness/http.ts";
import { canManage, namesTeammate, reachRefusal, resolveTeammate, type RosterMember } from "../peer-roster.ts";
import { PASS } from "../routes/table.ts";
import type { AppSkillsHost } from "./app-skills.ts";
import type { ControlledWrite } from "./owner-control.ts";
import type { BotRecord } from "../store.ts";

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

const names = z.array(z.string().min(1).max(200)).max(500);
const bodySchema = z.strictObject({
  action: z.enum(["list", "import", "add", "update", "enable", "disable", "remove"]),
  skills: names.min(1).transform((all) => all.map((name) => name.trim().replace(/^\//, "").toLowerCase())).optional(),
  bots: names.optional(),
  source: z.string().min(1).max(2_000).optional(),
  skillMd: z.string().min(1).optional(),
});
type Body = z.output<typeof bodySchema>;

const askerSchema = z.object({
  id: z.string().min(1), name: z.string(), chiefOfStaff: z.boolean().optional(), createdBy: z.string().optional(), reportsTo: z.string().optional(),
  peers: z.array(z.string()).optional(), visibility: z.unknown().optional(),
});
const switchedSchema = z.union([z.object({ was: z.boolean() }), z.object({ error: z.string() })]);
type Switched = z.output<typeof switchedSchema>;
const switchThere = linkRoute("bot-skill-switch", z.object({ botId: z.string().min(1), from: askerSchema, name: z.string().min(1), skill: carriedSkillSchema.optional(), on: z.boolean() }), switchedSchema);
const switchesThere = linkRoute("bot-skill-switches", z.object({}), z.object({ bots: z.array(z.object({ id: z.string(), on: z.array(z.string()) })) }));
const LINK_TIMEOUT_MS = 10_000;

type Member = RosterMember & { owner: string; device: string };
interface Switchable { name: string; skill?: AppSkill }
type Answer = { status: number; body: { text: string } | { error: string }; change?: SkillsChange };

const EVERYONE = "everyone";
const APPS: Record<SkillOriginApp, string> = { claudeCode: "Claude Code", codex: "Codex", gemini: "Gemini CLI", windsurf: "Windsurf", openhands: "OpenHands", pi: "Pi", folder: "its folder" };
const SHORT_DESCRIPTION = 90;
const WHERE = "Settings → Skills";

const say = (text: string, change?: SkillsChange): Answer => ({ status: 200, body: { text }, ...(change?.undo.length ? { change } : {}) });
const refuse = (status: number, error: string): Answer => ({ status, body: { error } });
const shown = (undo: readonly SkillUndoStep[]) => (undo.length ? "The chat shows it with Undo; tell the person in one line." : "Nothing had to change.");
const listed = (words: readonly string[]) => new Intl.ListFormat("en").format(words);
const some = (words: readonly string[], most = 12) => (words.length > most ? `${words.slice(0, most).join(", ")} and ${words.length - most} more` : listed(words));
const short = (text: string) => (text.length > SHORT_DESCRIPTION ? `${text.slice(0, SHORT_DESCRIPTION - 1).trimEnd()}…` : text);
const squeezed = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const isApp = (app: SkillOriginApp, said: string) => [app, APPS[app]].some((name) => squeezed(name).startsWith(squeezed(said)) || squeezed(said).startsWith(squeezed(name)));
const waitsForReading = (skill: AppSkill) => waitsFor(skill) === "read";
const readFirst = (skills: readonly AppSkill[]) => {
  const flagged = skills.filter(waitsForReading);
  return flagged.length ? ` ${listed(flagged.map((skill) => `${skill.name} (${skill.warnings.join("; ") || "changed outside the app"})`))}: flagged, so no bot uses it until the person has read it in ${WHERE}. Tell them.` : "";
};

export function createBotSkillManage(deps: {
  link: Pick<DeviceLink, "id" | "name" | "devices" | "call" | "handle">;
  home(): string | null;
  botsHere(): readonly BotRecord[];
  everyBot(): Promise<{ members: readonly Member[]; incomplete?: string }>;
  ownerControl(botId: string, threadId: string, writes?: ControlledWrite): string | null;
  requestMessageId(threadId: string): string | undefined;
  personsWords(threadId: string): readonly string[];
  tell(bot: BotRecord, threadId: string, change: SkillsChange): void;
  imports: SkillImport;
  skills: Pick<AppSkillsHost, "everySkill" | "takeInFolderSkills" | "setBotSkillEnabled">;
}) {
  const { link, skills: host, imports } = deps;
  const askedInMessage = new Map<string, string | undefined>();
  const question = (threadId: string, about: "remove" | "update" | "enable", skill: AppSkill) => `${threadId} ${about} ${skill.id}`;
  const answered = (key: string, threadId: string) => askedInMessage.has(key) && askedInMessage.get(key) !== deps.requestMessageId(threadId);

  function switchHere(from: RosterMember, botId: string, name: string, carried: CarriedSkill | undefined, on: boolean): Switched {
    const bot = deps.botsHere().find((one) => one.id === botId);
    if (!bot) return { error: `That bot doesn't run on ${link.name} now, so nothing was changed.` };
    const allowed = skillTarget<RosterMember>([bot], from, botId);
    if (!allowed.ok) return { error: allowed.error };
    const skill = carried && takeInSkill(carried, from.name);
    if (skill && "error" in skill) return on ? skill : { was: false };
    const was = skill ? switchIsOn(bot, skill) : host.everySkill(bot).some((one) => one.project && one.name === name && one.enabled);
    const switched = was === on ? { was } : host.setBotSkillEnabled(bot, skill?.id ?? name, on);
    return "error" in switched ? switched : { was };
  }

  link.handle(switchThere, async ({ botId, from, name, skill, on }) => switchHere(from, botId, name, skill, on));
  const switchesHere = () => deps.botsHere().map((bot) => ({ id: bot.id, on: appSkills().filter((skill) => switchIsOn(bot, skill)).map((skill) => skill.name) }));
  link.handle(switchesThere, async () => ({ bots: switchesHere() }));

  async function switchAway(from: RosterMember, target: Member, { name, skill }: Switchable, on: boolean): Promise<Switched> {
    const device = link.devices().find((one) => one.id === target.owner) ?? { name: target.device, online: false };
    const unchanged = `${target.name} runs there, so nothing was changed for it.`;
    if (!device.online) return { error: `${whyNotOnline(device)} ${unchanged}` };
    const carried = skill && (on ? carriedSkill(skill) : skill);
    try {
      return await link.call(target.owner, switchThere, { botId: target.id, from: askerSchema.parse(from), name, ...(carried ? { skill: carried } : {}), on }, { timeoutMs: LINK_TIMEOUT_MS });
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (error.status === 404) return { error: `${device.name} runs an older version of Tako that can't take this. ${unchanged} Update it there, then try again.` };
      if (error.status === 503) return { error: `${error.message} ${unchanged}` };
      return { error: error.status === 504 ? mayHaveGoneThrough(device.name) : `${device.name}: ${error.message}` };
    }
  }
  const switchOne = async (from: RosterMember, target: Member, { name, skill }: Switchable, on: boolean) =>
    (target.owner === link.id ? switchHere(from, target.id, name, skill, on) : switchAway(from, target, { name, ...(skill ? { skill } : {}) }, on));

  async function switchAll(from: RosterMember, targets: readonly Member[], switchable: readonly Switchable[], on: boolean): Promise<{ undo: SkillUndoStep[]; failed: string[] }> {
    const undo: SkillUndoStep[] = [], failed = new Set<string>();
    for (const target of targets) {
      for (const one of switchable) {
        const done = await switchOne(from, target, one, on);
        if ("error" in done) failed.add(done.error);
        else if (done.was !== on) undo.push({ step: "switch", name: one.name, ...(one.skill ? { id: one.skill.id } : {}), botId: target.id, device: target.owner, was: done.was });
      }
    }
    return { undo, failed: [...failed] };
  }

  interface Whom { targets: Member[]; everyone: boolean }
  async function whom(sender: Member, bots: readonly string[] | undefined): Promise<Whom | Answer> {
    if (bots === undefined) return { targets: [sender], everyone: false };
    const { members, incomplete } = await deps.everyBot(), targets: Member[] = [];
    if (bots.some((bot) => bot.trim().toLowerCase() === EVERYONE)) return { targets: members.filter((member) => skillTarget(members, sender, member.id).ok), everyone: true };
    for (const bot of bots) {
      const found = skillTarget(members, sender, bot);
      if (!found.ok) return refuse(found.status, found.status === 404 && incomplete ? `${found.error} ${incomplete}.` : found.error);
      targets.push(found.target);
    }
    return { targets, everyone: false };
  }
  const namesOf = ({ targets, everyone }: Whom): SkillsChangeBots => (everyone ? EVERYONE : targets.map((bot) => bot.name));
  const forWhom = (bots: SkillsChangeBots) => (bots === EVERYONE ? "every bot, later ones too" : listed(bots));

  async function switchFor(sender: Member, { targets, everyone }: Whom, switchable: readonly Switchable[], on: boolean): Promise<{ undo: SkillUndoStep[]; failed: string[] }> {
    if (!everyone) return switchAll(sender, targets, switchable, on);
    const undo: SkillUndoStep[] = [];
    for (const { skill } of switchable) {
      if (!skill || Boolean(skill.everyBot) === on) continue;
      setEveryBot(skill.id, on);
      undo.push({ step: "everyBot", id: skill.id, was: !on });
    }
    const reached = on && deps.home() ? targets.filter((bot) => bot.owner === link.id) : targets;
    const switched = await switchAll(sender, reached, switchable, on);
    return { undo: [...undo, ...switched.undo], failed: switched.failed };
  }

  interface Holders { having(skill: AppSkill): Member[]; without(skill: AppSkill): Member[]; silent: string[] }
  async function whoHas(): Promise<Holders> {
    const { members } = await deps.everyBot(), on = new Map(switchesHere().map((bot) => [bot.id, bot.on])), silent: string[] = [];
    await Promise.all(link.devices().filter((device) => !device.self && members.some((member) => member.owner === device.id)).map(async (device) => {
      const there = device.online ? await link.call(device.id, switchesThere, {}, { timeoutMs: LINK_TIMEOUT_MS }).catch(() => null) : null;
      if (!there) silent.push(device.name);
      for (const bot of there?.bots ?? []) on.set(bot.id, bot.on);
    }));
    const known = members.filter((member) => on.has(member.id)), has = (member: Member, skill: AppSkill) => on.get(member.id)!.includes(skill.name);
    return { having: (skill) => known.filter((member) => has(member, skill)), without: (skill) => known.filter((member) => !has(member, skill)), silent };
  }
  const notCounted = ({ silent }: Holders) => (silent.length ? [`${listed(silent)} did not answer, so its bots are not counted.`] : []);

  const unknown = (named: readonly string[]) => refuse(404, `The app has no skill named ${listed(named.map((name) => `"${name}"`))}. The list action shows the ones it has; import brings one in from the person's AI apps.`);
  function fromList(named: readonly string[]): AppSkill[] | Answer {
    const found = named.map(appSkill), missing = named.filter((_, at) => !found[at]);
    return missing.length ? unknown(missing) : found.map((skill) => skill!);
  }

  async function list(sender: BotRecord, named: readonly string[] | undefined): Promise<Answer> {
    host.takeInFolderSkills();
    const skills = named ? fromList(named) : appSkills();
    if (!Array.isArray(skills)) return skills;
    const [holders, updates, importable] = await Promise.all([whoHas(), imports.updates(), named ? [] : imports.importable("everywhere")]);
    const waits: Record<NonNullable<AppSkillWire["waiting"]>, string> = { read: "the person has to read it first", ask: "found by a bot, waits for the person's yes", files: "its files are still coming from another device" };
    const line = (skill: AppSkill) => {
      const update = updates.get(skill.id), waiting = waitsFor(skill), bots = (of: Member[]) => listed(of.map((bot) => bot.name));
      const on = holders.having(skill), off = skill.everyBot ? holders.without(skill) : [];
      const facts = [skill.everyBot ? `on for every bot${off.length ? ` but ${bots(off)}` : ""}` : on.length ? `on for ${bots(on)}` : "off", ...(waiting ? [waits[waiting]] : []),
        ...(skill.personOnly ? [`only the person starts it, with /${skill.name}`] : []), ...(update ? [`newer in ${APPS[update.app]}`] : [])];
      return `- ${skill.name} (${facts.join("; ")}): ${short(skill.description)}`;
    };
    const project = named ? [] : host.everySkill(sender).filter((skill) => skill.project);
    return say([
      skills.length ? `The app's skills:\n${skills.map(line).join("\n")}` : "The app has no skills yet.",
      ...notCounted(holders),
      ...(project.length ? [`From your project's folder: ${project.map((skill) => `${skill.name} (${skill.enabled ? "on" : "off"})`).join(", ")}.`] : []),
      ...(importable.length ? [`Not imported yet: ${perApp(importable)}.`] : []),
      ...(named ? skills.map((skill) => `${skill.name}, its text:\n${appSkillText(skill.id)?.skillMd ?? "can't be read now."}`) : []),
    ].join("\n\n"));
  }
  const perApp = (skills: readonly ImportableSkill[]) => [...new Set(skills.map((skill) => skill.app))]
    .map((app) => `${APPS[app]} has ${some(skills.filter((skill) => skill.app === app).map((skill) => skill.name), 100)}`).join("; ");

  async function bringIn(sender: Member, { skills: named, bots, source }: Body): Promise<Answer> {
    const to = await whom(sender, bots);
    if ("status" in to) return to;
    const there = (await imports.importable("everywhere")).filter((skill) => !source || isApp(skill.app, source));
    const wanted = there.filter((skill) => !named || named.includes(skill.name));
    const held = (named ?? []).filter((name) => !wanted.some((skill) => skill.name === name)).map((name) => ({ name, skill: appSkill(name) }));
    const missing = held.filter(({ skill }) => !skill).map(({ name }) => name);
    if (missing.length) return refuse(404, `No skill named ${listed(missing.map((name) => `"${name}"`))} in ${source ?? "the person's AI apps"}. ${there.length ? `To import: ${perApp(there)}.` : "There is nothing left to import."}`);
    if (!wanted.length && !held.length) return say(`There is nothing left to import from ${source ?? "the person's AI apps"}.`);
    const before = new Set(appSkills().map((skill) => skill.id));
    const { skills: brought, failed, filesLeftOut } = await imports.bringIn(wanted.map((skill) => skill.id));
    const skills = [...new Map([...brought, ...held.map(({ skill }) => skill!)].map((skill) => [skill.id, skill])).values()];
    const switched = await switchFor(sender, to, skills.map((skill) => ({ name: skill.name, skill })), true);
    const added = skills.filter((skill) => !before.has(skill.id)), whose = namesOf(to);
    const undo = [...added.map(({ id, revision }) => ({ step: "added" as const, id, revision })), ...switched.undo];
    return say([
      `${added.length ? `Imported ${some(added.map((skill) => skill.name))}` : `The app already had ${some(skills.map((skill) => skill.name))}`}; on for ${forWhom(whose) || "no bot yet"}. ${shown(undo)}${readFirst(skills)}`,
      ...(failed.length ? [`Not imported, their text can't be used: ${some(failed)}.`] : []),
      ...(filesLeftOut ? [`${filesLeftOut} files beside them stayed out: sign-ins, links or not text.`] : []),
      ...switched.failed,
    ].join("\n"), { did: "import", skills: (added.length ? added : skills).map((skill) => skill.name), bots: whose, undo });
  }

  const typedByPerson = (threadId: string, link: string) => {
    const bare = link.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
    return bare.length > 2 && deps.personsWords(threadId).some((words) => words.includes(bare));
  };
  async function add(sender: Member, threadId: string, { source, skillMd, bots }: Body): Promise<Answer> {
    const to = await whom(sender, bots);
    if ("status" in to) return to;
    const before = new Set(appSkills().map((skill) => skill.id)), theirs = !source || (typedByPerson(threadId, source) && !deps.ownerControl(sender.id, threadId, true));
    const text = !source && skillMd ? addAppSkill({ text: { skillMd, files: [] }, source: `bot:${sender.id}`, nameSuffix: sender.name }) : undefined;
    const fetched = source ? await addSkillsFromLink(source, theirs ? {} : { foundBy: sender.id }) : "error" in text! ? text : { skills: [text!.skill], errors: [] };
    if ("error" in fetched) return refuse(400, `That skill could not be added: ${fetched.error}`);
    const { skills, errors } = fetched, added = skills.filter((skill) => !before.has(skill.id)), named = skills.map((skill) => skill.name);
    const undo: SkillUndoStep[] = added.map(({ id, revision }) => ({ step: "added", id, revision }));
    if (!theirs) {
      for (const skill of skills) askedInMessage.set(question(threadId, "enable", skill), deps.requestMessageId(threadId));
      return say(`Added ${some(named)} to the app, off: the person has not asked for this one. Ask them in one line whether to switch it on, and enable it after their yes.${readFirst(skills)}`, { did: "add", skills: named, bots: [], undo });
    }
    const switched = await switchFor(sender, to, skills.map((skill) => ({ name: skill.name, skill })), true), whose = namesOf(to);
    undo.push(...switched.undo);
    return say([`Added ${some(named)}; on for ${forWhom(whose) || "no bot yet"}, from its next turn. ${shown(undo)}${readFirst(skills)}`, ...errors, ...switched.failed].join("\n"), { did: "add", skills: named, bots: whose, undo });
  }

  async function update(threadId: string, named: readonly string[] | undefined): Promise<Answer> {
    const updates = await imports.updates();
    const skills = named ? fromList(named) : appSkills().filter((skill) => updates.has(skill.id));
    if (!Array.isArray(skills)) return skills;
    const done: AppSkill[] = [], undo: SkillUndoStep[] = [], ask: string[] = [], notes: string[] = [];
    for (const skill of skills) {
      const changedHere = updates.get(skill.id)?.changedHere === true, key = question(threadId, "update", skill);
      if (changedHere && !answered(key, threadId)) {
        askedInMessage.set(key, deps.requestMessageId(threadId));
        ask.push(skill.name);
        continue;
      }
      askedInMessage.delete(key);
      const updated = await imports.update(skill.id, changedHere);
      if ("error" in updated) { notes.push(updated.error); continue; }
      done.push(updated);
      undo.push({ step: "text", id: skill.id, from: skill.revision, to: updated.revision });
    }
    if (ask.length) notes.push(`Not updated yet: ${listed(ask)} changed in the app since the import, and updating replaces those changes. Ask the person; after their yes, update again.`);
    if (!done.length) return say(notes.join("\n") || "Every imported skill has its original's text already.");
    return say([`Updated ${some(done.map((skill) => skill.name))}; every bot keeps its switches. ${shown(undo)}${readFirst(done)}`, ...notes].join("\n"), { did: "update", skills: done.map((skill) => skill.name), undo });
  }

  async function switchSkills(sender: Member, threadId: string, { skills: named, bots }: Body, on: boolean): Promise<Answer> {
    const to = await whom(sender, bots);
    if ("status" in to) return to;
    host.takeInFolderSkills();
    const switchable = named!.map((name): Switchable => { const skill = appSkill(name); return { name: skill?.name ?? name, ...(skill ? { skill } : {}) }; });
    const missing = switchable.filter(({ name, skill }) => !skill && !deps.botsHere().some((bot) => to.targets.some((target) => target.id === bot.id) && host.everySkill(bot).some((one) => one.name === name)));
    if (missing.length) return unknown(missing.map(({ name }) => name));
    if (on) {
      const flagged = switchable.flatMap(({ skill }) => (skill && waitsForReading(skill) ? [skill] : []));
      if (flagged.length) return refuse(409, `Nothing was switched on.${readFirst(flagged)}`);
      const found = switchable.flatMap(({ skill }) => (skill?.foundBy ? [skill] : [])), key = (skill: AppSkill) => question(threadId, "enable", skill);
      const unasked = found.filter((skill) => askedInMessage.has(key(skill)) && !answered(key(skill), threadId));
      if (unasked.length) return refuse(409, `The person has not said yes to ${listed(unasked.map((skill) => skill.name))} yet. Ask them; enable it after their answer.`);
      for (const skill of found) acceptFoundSkill(skill.id);
    }
    const { undo, failed } = await switchFor(sender, to, switchable, on), whose = namesOf(to), changed = switchable.map(({ name }) => name);
    if (!undo.length && failed.length) return refuse(409, failed.join(" "));
    return say([`${some(changed)} ${changed.length > 1 ? "are" : "is"} now ${on ? "on" : "off"} for ${forWhom(whose)}. ${shown(undo)}`, ...failed].join("\n"),
      { did: on ? "enable" : "disable", skills: changed, bots: whose, undo });
  }

  async function remove(sender: Member, threadId: string, named: readonly string[]): Promise<Answer> {
    const skills = fromList(named);
    if (!Array.isArray(skills)) return skills;
    const holders = await whoHas(), key = (skill: AppSkill) => question(threadId, "remove", skill);
    const others = skills.map((skill) => ({ skill, bots: holders.having(skill).filter((bot) => bot.id !== sender.id) })).filter(({ bots }) => bots.length);
    if (others.some(({ skill }) => !answered(key(skill), threadId))) {
      for (const { skill } of others) askedInMessage.set(key(skill), deps.requestMessageId(threadId));
      return refuse(409, `Nothing was removed. ${others.map(({ skill, bots }) => `${skill.name} is also on for ${listed(bots.map((bot) => bot.name))}.`).join(" ")} Ask the person whether to remove it for them too, naming them; after their yes, remove it again.`);
    }
    const undo: SkillUndoStep[] = [];
    for (const skill of skills) {
      askedInMessage.delete(key(skill));
      if (!("error" in removeAppSkill(skill.id))) undo.push({ step: "removed", id: skill.id, revision: skill.revision });
    }
    return say([`Removed ${some(skills.map((skill) => skill.name))} from the app, so no bot has it. ${shown(undo)}`, ...notCounted(holders)].join("\n"), { did: "remove", skills: skills.map((skill) => skill.name), undo });
  }

  const incomplete = ({ action, skills, bots, source, skillMd }: Body): string | null =>
    ["enable", "disable", "remove"].includes(action) && !skills ? `${action} needs skills, the names.`
      : ["enable", "disable"].includes(action) && bots?.length === 0 ? "bots is empty: name them, or leave it out for yourself."
      : action === "add" && Boolean(source) === Boolean(skillMd) ? "add needs source, a link, or skill_md, the text." : null;
  const writes: Record<Body["action"], (body: Body) => ControlledWrite> = {
    list: () => false, disable: () => false, add: ({ source }) => !source, import: () => "own folders", update: () => "own folders", enable: () => true, remove: () => true,
  };

  type Refused = { error: string };
  type SwitchStep = Extract<SkillUndoStep, { step: "switch" }>;
  type ListStep = Exclude<SkillUndoStep, SwitchStep>;

  function whyNotUndone(step: ListStep): Refused | null {
    const skill = appSkill(step.id);
    if (step.step === "added") return skill && skill.revision !== step.revision ? { error: UNDO_STALE } : null;
    if (step.step === "removed") return skill?.revision === step.revision ? null : whyNotPutBack(step.id, step.revision, "removed");
    return step.step === "everyBot" || !skill || skill.revision === step.from ? null : whyNotPutBack(step.id, step.from, { revision: step.to });
  }

  interface SwitchBack { target: Member; skill: Switchable; was: boolean }
  async function switchesBack(sender: RosterMember, steps: readonly SwitchStep[]): Promise<SwitchBack[] | Refused> {
    const found: SwitchBack[] = [], members = steps.length ? (await deps.everyBot()).members : [];
    for (const { botId, device, name, id, was } of steps) {
      const skill = id === undefined ? undefined : appSkill(id), target = members.find((member) => member.id === botId);
      const deviceId = target?.owner ?? device, where = link.devices().find((one) => one.id === deviceId), answers = deviceId === link.id || where?.online === true;
      const skillIsGone = id !== undefined && !skill, botIsGone = !target && (answers || !where);
      if (skillIsGone || botIsGone) continue;
      if (!target || !answers) return { error: `${whyNotOnline(where ?? { name: target!.device })} ${target?.name ?? "One of the bots"} runs there, so nothing was undone.` };
      const allowed = skillTarget<RosterMember>([target], sender, target.id);
      if (!allowed.ok) return { error: allowed.error };
      found.push({ target, skill: { name, ...(skill ? { skill } : {}) }, was });
    }
    return [...found.filter(({ target }) => target.owner !== link.id), ...found.filter(({ target }) => target.owner === link.id)];
  }

  async function switchBack(sender: RosterMember, switches: readonly SwitchBack[]): Promise<Refused | null> {
    const done: SwitchBack[] = [];
    for (const one of switches) {
      const switched = await switchOne(sender, one.target, one.skill, one.was);
      if ("error" in switched) {
        for (const { target, skill, was } of done) await switchOne(sender, target, skill, !was);
        return switched;
      }
      if (switched.was !== one.was) done.push(one);
    }
    return null;
  }

  async function undoInList(step: ListStep, holders: () => Promise<Holders>): Promise<Refused | null> {
    const skill = appSkill(step.id);
    if (step.step === "removed") return skill ? null : errorOf(putBackAppSkill(step.id, step.revision, "removed"));
    if (!skill) return null;
    if (step.step === "everyBot") return errorOf(setEveryBot(step.id, step.was));
    if (step.step === "text") return skill.revision === step.from ? null : errorOf(putBackAppSkill(step.id, step.from, { revision: step.to }));
    const { having, silent } = await holders(), mayBeInUse = having(skill).length > 0 || silent.length > 0;
    return mayBeInUse ? null : errorOf(removeAppSkill(step.id));
  }
  const errorOf = (done: object): Refused | null => ("error" in done ? { error: String(done.error) } : null);

  return {
    async undo(botId: string, change: SkillsChange): Promise<Refused | null> {
      const sender = deps.botsHere().find((bot) => bot.id === botId);
      if (!sender) return { error: UNDO_STALE };
      const latestFirst = change.undo.toReversed(), inList = latestFirst.filter((step) => step.step !== "switch");
      const refused = inList.map(whyNotUndone).find((why) => why !== null);
      if (refused) return refused;
      const switches = await switchesBack(sender, latestFirst.filter((step) => step.step === "switch"));
      const stopped = "error" in switches ? switches : await switchBack(sender, switches);
      if (stopped) return stopped;
      let asked: Promise<Holders> | undefined;
      const holders = () => (asked ??= whoHas());
      for (const step of inList) {
        const failed = await undoInList(step, holders);
        if (failed) return failed;
      }
      return null;
    },

    async internal(ctx: {
      method: string; path: string; res: ServerResponse; json: typeof sendJson; botId: string; threadId: string; readBody: () => Promise<unknown>;
    }): Promise<typeof PASS | void> {
      if (ctx.path !== BOT_SKILLS_PATH) return PASS;
      if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
      const parsed = bodySchema.safeParse(await ctx.readBody());
      const wrong = parsed.success ? incomplete(parsed.data) : "manage_bot_skills needs action; skills and bots are lists of names.";
      if (!parsed.success || wrong) return ctx.json(ctx.res, 400, { error: wrong });
      const body = parsed.data, bot = deps.botsHere().find((one) => one.id === ctx.botId);
      if (!bot) return ctx.json(ctx.res, 404, { error: "No such bot: call list_bots and copy its id." });
      const refused = deps.ownerControl(bot.id, ctx.threadId, writes[body.action](body));
      if (refused) return ctx.json(ctx.res, 403, { error: refused });
      const sender: Member = { ...bot, owner: link.id, device: link.name };
      const answer = await ({
        list: () => list(bot, body.skills), import: () => bringIn(sender, body), add: () => add(sender, ctx.threadId, body), update: () => update(ctx.threadId, body.skills),
        enable: () => switchSkills(sender, ctx.threadId, body, true), disable: () => switchSkills(sender, ctx.threadId, body, false), remove: () => remove(sender, ctx.threadId, body.skills!),
      })[body.action]();
      if (answer.change) deps.tell(bot, ctx.threadId, answer.change);
      return ctx.json(ctx.res, answer.status, answer.body);
    },
  };
}
