import { z } from "zod";

import { parseSkillMd, scanSkillText } from "../../../packages/shared/skill-md.ts";
import { addSkillsFromLink } from "../app-skills/from-link.ts";
import { markSkillRead, ownSkill, ownSkillText, removeOwnSkill, replaceOwnSkill } from "../app-skills/own-skills.ts";
import { listStagedSkillWrites, type StagedSkillWrite } from "../app-skills/written.ts";
import type { AppSkillsHost } from "../host/app-skills.ts";
import { botSkillTemplateSchema } from "../new-bot-defaults.ts";
import type { Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotSkillsRouteDeps {
  store: Store;
  skills: AppSkillsHost;
  stagedSkillListing(staged: StagedSkillWrite): Omit<StagedSkillWrite, "files" | "baseRevision">;
}

const skillPatchSchema = z.union([z.strictObject({ enabled: z.boolean() }), z.strictObject({ read: z.literal(true) }), z.strictObject({ text: z.string().min(1) })]);

function templateFromSkillMd(text: string) {
  const parsed = parseSkillMd(text);
  if ("error" in parsed) return parsed;
  return { name: parsed.name, description: parsed.description, source: "written:app action", text, enabled: scanSkillText(text).length === 0 };
}

export function createBotSkillsRoutes({ store, skills, stagedSkillListing }: BotSkillsRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, json, readBody }) => {
    let m = path.match(/^\/api\/bots\/([\w-]+)\/skill-template$/);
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
      const installed = skills.addForBot(bot, { text: { skillMd: input.text, files: [] }, source: input.source, ...(input.enabled ? { trusted: true } : { off: true }) });
      return "error" in installed ? json(res, 422, installed) : json(res, 201, { installed });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/skills$/);
    if (m && method === "GET") {
      const bot = store.bot(m[1]!);
      if (!bot) return json(res, 404, { error: "no such bot" });
      skills.takeInFolderSkills(bot);
      // The thread names a folder on disk: only one of this bot's own threads may pick it.
      const asked = url.searchParams.get("threadId"), threadId = asked && store.taskByThread(bot.id, asked) ? asked : bot.threadId;
      return json(res, 200, {
        skills: skills.everySkill(bot, threadId),
        engineSkills: skills.engineSkills(bot, threadId).map(({ name, description }) => ({ name, description })),
        staged: listStagedSkillWrites(bot.id).map(stagedSkillListing),
      });
    }
    if (m && method === "POST") {
      const bot = store.bot(m[1]!), body = z.strictObject({ source: z.string().min(1).max(2000) }).safeParse(await readBody(req));
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (!body.success) return json(res, 400, { error: "send source, a GitHub or skills.sh link" });
      const added = await addSkillsFromLink(bot.id, body.data.source);
      if ("error" in added) return json(res, 422, added);
      const names = new Set(added.skills.map((skill) => skill.name));
      return json(res, 201, { ...added, skills: skills.everySkill(bot).filter((skill) => names.has(skill.name)) });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/skills\/([a-z0-9-]+)$/);
    if (m) {
      const bot = store.bot(m[1]!), name = m[2]!;
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (method === "GET") {
        const text = skills.readBotSkillFile(bot, name);
        return text === null && !ownSkill(bot.id, name) ? json(res, 404, { error: "no such skill" }) : json(res, 200, { text, files: ownSkillText(bot.id, name)?.files.map(({ path, content }) => ({ path, content })) ?? [] });
      }
      if (method === "PATCH") {
        const body = skillPatchSchema.safeParse(await readBody(req));
        if (!body.success) return json(res, 400, { error: "send enabled as true or false, read as true, or text, the whole SKILL.md" });
        const skill = "enabled" in body.data ? skills.setBotSkillEnabled(bot, name, body.data.enabled)
          : "read" in body.data ? markSkillRead(bot.id, name)
          : replaceOwnSkill(bot.id, name, { skillMd: body.data.text, files: ownSkillText(bot.id, name)?.files ?? [] }, { trusted: true });
        return "error" in skill ? json(res, 409, skill) : json(res, 200, { ok: true });
      }
      if (method === "DELETE") {
        const removed = removeOwnSkill(bot.id, name);
        return "error" in removed ? json(res, 404, removed) : json(res, 200, { ok: true });
      }
    }
    return PASS;
  };
}
