import { z } from "zod";

import { parseSkillMd, scanSkillText } from "../../../packages/shared/skill-md.ts";
import type { SkillImport } from "../app-skills/import.ts";
import { addSkillsFromLink } from "../app-skills/from-link.ts";
import { addAppSkill, appSkill, appSkills, appSkillText, appSkillWire, clearWait, removeAppSkill, setEveryBot } from "../app-skills/list.ts";
import { listStagedSkillWrites, type StagedSkillWrite } from "../app-skills/written.ts";
import type { AppSkillsHost } from "../host/app-skills.ts";
import { botSkillTemplateSchema } from "../new-bot-defaults.ts";
import type { Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotSkillsRouteDeps {
  store: Store;
  skills: AppSkillsHost;
  imports: SkillImport;
  stagedSkillListing(staged: StagedSkillWrite): Omit<StagedSkillWrite, "files" | "baseRevision">;
}

const newSkillSchema = z.union([z.strictObject({ source: z.string().min(1).max(2000) }), z.strictObject({ text: z.string().min(1) })]);
const importSchema = z.strictObject({ ids: z.array(z.string()).min(1).max(1_000), botId: z.string().optional() });
const appSkillPatchSchema = z.union([z.strictObject({ everyBot: z.boolean() }), z.strictObject({ read: z.literal(true) })]);

function templateFromSkillMd(text: string) {
  const parsed = parseSkillMd(text);
  if ("error" in parsed) return parsed;
  return { name: parsed.name, description: parsed.description, source: "written:app action", text, enabled: scanSkillText(text).length === 0 };
}

export function createBotSkillsRoutes({ store, skills, imports, stagedSkillListing }: BotSkillsRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, json, readBody }) => {
    if (path === "/api/app-skills" && method === "GET") {
      skills.takeInFolderSkills();
      const updates = await imports.updates();
      return json(res, 200, { skills: appSkills().map((skill) => ({ ...appSkillWire(skill), ...(updates.has(skill.id) ? { update: updates.get(skill.id) } : {}) })) });
    }
    if (path === "/api/app-skills" && method === "POST") {
      const body = newSkillSchema.safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: "send source, a GitHub or skills.sh link, or text, a SKILL.md" });
      if ("source" in body.data) {
        const fetched = await addSkillsFromLink(body.data.source);
        return "error" in fetched ? json(res, 422, fetched) : json(res, 201, { ...fetched, skills: fetched.skills.map(appSkillWire) });
      }
      const added = addAppSkill({ text: { skillMd: body.data.text, files: [] }, source: "written:app", from: "2" });
      return "error" in added ? json(res, 422, added) : json(res, 201, { skills: [appSkillWire(added.skill)], errors: [] });
    }
    if (path === "/api/app-skills/import" && method === "GET") return json(res, 200, { skills: await imports.importable() });
    if (path === "/api/app-skills/import" && method === "POST") {
      const body = importSchema.safeParse(await readBody(req)), bot = body.success && body.data.botId !== undefined ? store.bot(body.data.botId) : undefined;
      if (!body.success) return json(res, 400, { error: "send ids of skills to import, and botId for the bot they are on for" });
      if (body.data.botId !== undefined && !bot) return json(res, 404, { error: "no such bot" });
      const { skills: added, ...rest } = await imports.bringIn(body.data.ids);
      if (bot) for (const skill of added) skills.setBotSkillEnabled(bot, skill.id, true);
      return json(res, 200, { skills: added.map(appSkillWire), ...rest });
    }
    let m = path.match(/^\/api\/app-skills\/([a-f0-9]{16})\/update$/);
    if (m && method === "POST") {
      const body = z.strictObject({ evenIfChanged: z.boolean().optional() }).safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: "evenIfChanged must be true or false" });
      const updated = await imports.update(m[1]!, body.data.evenIfChanged);
      return "error" in updated ? json(res, 409, updated) : json(res, 200, { skill: appSkillWire(updated) });
    }
    m = path.match(/^\/api\/app-skills\/([a-f0-9]{16})$/);
    if (m) {
      const skill = appSkill(m[1]!);
      if (!skill) return json(res, 404, { error: "no such skill" });
      if (method === "GET") {
        const text = appSkillText(skill.id);
        return json(res, 200, { skill: appSkillWire(skill), text: text?.skillMd ?? null, files: text?.files.map((file) => ({ path: file.path, content: file.content })) ?? [] });
      }
      if (method === "PATCH") {
        const body = appSkillPatchSchema.safeParse(await readBody(req));
        if (!body.success) return json(res, 400, { error: "send everyBot as true or false, or read as true" });
        const changed = "read" in body.data ? clearWait(skill.id, "read") : setEveryBot(skill.id, body.data.everyBot);
        return "error" in changed ? json(res, 409, changed) : json(res, 200, { skill: appSkillWire(changed) });
      }
      if (method === "DELETE") {
        const removed = removeAppSkill(skill.id);
        return "error" in removed ? json(res, 409, removed) : json(res, 200, { ok: true });
      }
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/skill-template$/);
    if (m && method === "POST") {
      const bot = store.bot(m[1]!);
      if (!bot) return json(res, 404, { error: "no such bot" });
      const body = await readBody(req);
      const written = z.strictObject({ text: z.string() }).safeParse(body);
      const template = written.success ? templateFromSkillMd(written.data.text) : null;
      if (template && "error" in template) return json(res, 400, { error: template.error });
      const checked = botSkillTemplateSchema.safeParse(template ?? body);
      if (!checked.success) return json(res, 400, { error: checked.error.message });
      const input = checked.data;
      const parsed = parseSkillMd(input.text);
      if ("error" in parsed || parsed.name !== input.name) return json(res, 400, { error: "Skill name does not match its contents" });
      const installed = skills.addForBot(bot, { text: { skillMd: input.text, files: [] }, source: input.source, from: bot.name, read: input.enabled }, input.enabled);
      return "error" in installed ? json(res, 422, installed) : json(res, 201, { installed });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/skills$/);
    if (m && method === "GET") {
      const bot = store.bot(m[1]!);
      if (!bot) return json(res, 404, { error: "no such bot" });
      skills.takeInFolderSkills();
      // The thread names a folder on disk: only one of this bot's own threads may pick it.
      const asked = url.searchParams.get("threadId");
      return json(res, 200, {
        skills: skills.everySkill(bot, asked && store.taskByThread(bot.id, asked) ? asked : bot.threadId),
        staged: listStagedSkillWrites(bot.id).map(stagedSkillListing),
      });
    }
    if (m && method === "POST") {
      const body = z.object({ source: z.string().min(1).max(2000) }).safeParse(await readBody(req));
      if (!body.success) return json(res, 400, { error: "source must be a GitHub or skills.sh URL, or owner/repo" });
      const fetched = await addSkillsFromLink(body.data.source);
      return "error" in fetched ? json(res, 422, fetched) : json(res, 201, { installed: fetched.skills.map(appSkillWire), errors: fetched.errors });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/skills\/([a-z0-9-]+)$/);
    if (m) {
      const bot = store.bot(m[1]!), name = m[2]!;
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (method === "GET") {
        const text = skills.readBotSkillFile(bot, name);
        return text === null ? json(res, 404, { error: "no such skill" }) : json(res, 200, { text });
      }
      if (method === "PATCH") {
        const body = z.object({ enabled: z.boolean() }).safeParse(await readBody(req));
        if (!body.success) return json(res, 400, { error: "enabled must be true or false" });
        const skill = skills.setBotSkillEnabled(bot, name, body.data.enabled);
        return "error" in skill ? json(res, 409, skill) : json(res, 200, { skill });
      }
      if (method === "DELETE") {
        const left = skills.takeFromBot(bot, name);
        return left ? json(res, 404, left) : json(res, 200, { ok: true });
      }
    }
    return PASS;
  };
}
