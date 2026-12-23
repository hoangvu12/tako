import { accessFromVisibility } from "../../../packages/shared/bot-access.ts";
import { BOT_SHARING_OFF_ERROR, widensAccess } from "../../../packages/shared/bot-sharing.ts";
import type { WireBot } from "../../../packages/shared/wire.ts";
import { botSharingOn } from "../bot-sharing.ts";
import { freshLook } from "../bot-look.ts";
import { takeImportName } from "../../../packages/shared/import-name.ts";
import { validateBotCwd } from "../bot-cwd.ts";
import { parseBotProfilePatch } from "../bot-profile.ts";
import { parseVisibility } from "../bot-visibility.ts";
import type { AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { botMcpListError, MAX_MCP_SERVERS_OFF } from "../mcp-registry.ts";
import { resolveBotCreationDefaults } from "../new-bot-defaults.ts";
import { appSkills, keepOnlyAppSkills } from "../app-skills/list.ts";
import type { AppSkillsHost } from "../host/app-skills.ts";
import { PRESET_UNAVAILABLE_MESSAGE, applyPresetToBot, type PresetStore } from "../presets.ts";
import { adminOnlyBotSetting, clientBotPatchViolation } from "../request-auth.ts";
import type { RoutineManager } from "../routines.ts";
import { parseSkillMd } from "../../../packages/shared/skill-md.ts";
import type { BotRecord, Store } from "../store.ts";
import { memoryDate } from "../workspace.ts";
import { importMemoryText } from "../memory-library-import.ts";
import { PASS, type RouteHandler } from "./table.ts";

export type ModelSelectionCheck = { ok: true; selection: ModelSelection } | { ok: false; status: number; error: string };

export interface BotCreateRouteDeps {
  store: Store;
  cfg: AppConfig;
  presetStore: Pick<PresetStore, "resolve">;
  desktopManaged: boolean;
  maxWorkspaceBots: number;
  routines(): RoutineManager | null;
  storedAvatarExists(avatarUrl: string): boolean;
  defaultSelection(): Promise<ModelSelection>;
  checkedModelSelection(raw: unknown, current?: { selection: ModelSelection; busy: boolean }, requireAvailableModel?: boolean): ModelSelectionCheck;
  wireBot(bot: BotRecord): WireBot;
  skills: Pick<AppSkillsHost, "addForBot">;
  /** Starts writing personal answers for a new bot's setup card; never awaited. */
  personaliseSetupCard?(bot: BotRecord): void;
}

const OWN_ID = /^[\w-]{8,128}$/;

/** A bot sent from the person's other computer keeps its id and its conversation's, so later sends and Bring newer
 * chats find it. Only ids in the server's own form, and only while nothing here uses them. */
export function keptBotIds(body: Record<string, unknown>, store: Pick<Store, "ownBot" | "bot" | "botByThread">): { id?: string; threadId?: string } | { error: string } {
  const { id, threadId } = body;
  if (id === undefined && threadId === undefined) return {};
  if (typeof id !== "string" || !OWN_ID.test(id) || (threadId !== undefined && (typeof threadId !== "string" || !OWN_ID.test(threadId)))) {
    return { error: "id and threadId must be ids of letters, digits, - and _ (8 to 128)" };
  }
  if (store.ownBot(id) || store.botByThread(id)) return { error: "a bot with this id already exists here" };
  if (threadId !== undefined && (threadId === id || store.bot(threadId) || store.botByThread(threadId))) {
    return { error: "this conversation id is already used here" };
  }
  return { id, ...(threadId === undefined ? {} : { threadId }) };
}

/** The fields a request to make a bot asks for itself. The New bot defaults it may take are the host owner's choice. */
function askedSettings(body: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, threadId: _threadId, useDefaults: _useDefaults, settings, ...asked } = body;
  return { ...(settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {}), ...asked };
}

export function createBotCreateRoutes(deps: BotCreateRouteDeps): RouteHandler {
  const {
    store, cfg, presetStore,
    maxWorkspaceBots: MAX_WORKSPACE_BOTS,
    storedAvatarExists, defaultSelection, checkedModelSelection, wireBot, skills,
  } = deps;
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const routines = deps.routines();
    if (method === "POST" && path === "/api/bots") {
      let body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json(res, 400, { error: "bot must be a JSON object" });
      }
      if (req.headers["x-dusk-companion"] === "1") {
        const field = adminOnlyBotSetting(askedSettings(body));
        if (field) {
          return json(res, 403, { error: `forbidden: a paired device may say who a new bot is and how it looks, not "${field}"; set that on the host computer` });
        }
      }
      const kept = keptBotIds(body, store);
      if ("error" in kept) return json(res, kept.error.includes("already") ? 409 : 400, { error: kept.error });
      const { id: _id, threadId: _threadId, ...rest } = body;
      body = rest;
      const template = resolveBotCreationDefaults(cfg.newBotDefaults, body);
      const settings = template.profile;
      if (auth.kind === "session" && !auth.scopes.includes("admin")) {
        const field = clientBotPatchViolation(settings);
        if (field || body.preset !== undefined || template.skills.length || template.routines.length || Object.keys(template.memory).length) {
          return json(res, 403, { error: "Creating a bot with these defaults needs the admin scope" });
        }
      }
      if (body.preset !== undefined && (typeof body.preset !== "string" || !/^[\w-]{1,64}$/.test(body.preset))) {
        return json(res, 400, { error: "preset must be a preset id from New bot" });
      }
      const preset = typeof body.preset === "string" ? presetStore.resolve(body.preset) : null;
      if (body.preset !== undefined && !preset) return json(res, 404, { error: PRESET_UNAVAILABLE_MESSAGE });
      body = { ...body, ...settings, name: settings.name };
      // Custom comes only through the desktop's private channel.
      if (settings.approvalMode === "custom") {
        return json(res, 403, { error: "Custom approval requires the desktop permission flow. Use the bot creation dialog or choose another level for API creation." });
      }
      if (settings.computer === "local" && settings.approvalMode === "auto" && body.acknowledgeLocalAuto !== true) {
        return json(res, 400, { error: "Auto mode on this computer requires confirming the warning first (acknowledgeLocalAuto)" });
      }
      if (settings.avatarUrl && !storedAvatarExists(settings.avatarUrl)) {
        return json(res, 400, { error: "avatarUrl must reference an existing stored image" });
      }
      if (settings.browserProfile && settings.browserProfile !== "guest" && !(cfg.browserProfiles ?? []).some(profile => profile.id === settings.browserProfile)) {
        return json(res, 400, { error: "browserProfile must name an existing browser profile" });
      }
      if (botMcpListError(settings.mcpServers ?? []) || botMcpListError(settings.mcpServersOff ?? [], MAX_MCP_SERVERS_OFF)) {
        return json(res, 400, { error: "Invalid MCP server selection" });
      }
      const checkedCwd = validateBotCwd(settings.cwd ?? null);
      if (!checkedCwd.ok) return json(res, 400, { error: checkedCwd.error });
      if (body.requireAvailableModel !== undefined && typeof body.requireAvailableModel !== "boolean") {
        return json(res, 400, { error: "requireAvailableModel must be true or false" });
      }
      if (body.requireAvailableModel === true && body.modelSelection === undefined) {
        return json(res, 400, { error: "requireAvailableModel requires modelSelection" });
      }
      const profileInput = Object.fromEntries(
        ["name", "title", "description", "look", "takoBody"]
          .filter((key) => body[key] !== undefined)
          .map((key) => [key, body[key]]),
      );
      const profile = parseBotProfilePatch(profileInput, true);
      if (!profile.ok) return json(res, 400, { error: profile.error });
      let section: string | undefined;
      if (body.section !== undefined && body.section !== null) {
        if (typeof body.section !== "string") return json(res, 400, { error: "section must be a string" });
        section = body.section.trim() || undefined;
        if (section && section.length > 60) {
          return json(res, 400, { error: "section must be at most 60 characters" });
        }
      }
      let selection: ModelSelection;
      if (body.modelSelection === undefined) {
        selection = await defaultSelection();
      } else {
        const checked = checkedModelSelection(body.modelSelection, undefined, body.requireAvailableModel === true);
        if (!checked.ok) return json(res, checked.status, { error: checked.error });
        selection = checked.selection;
      }
      // The capacity check sits beside the synchronous write, after every await.
      if (store.bots.length >= MAX_WORKSPACE_BOTS) {
        return json(res, 409, { error: `this workspace is limited to ${MAX_WORKSPACE_BOTS} bots` });
      }
      // Apply the audience before creation can announce the bot to members.
      const created = body.visibility === undefined ? null : parseVisibility(body.visibility);
      if (created && !created.ok) return json(res, 400, { error: created.error });
      // a bot moving in from another computer keeps the audience it had; only a new bot asked to be shared is refused
      if (created?.ok && !kept.id && !botSharingOn() && widensAccess({ everyone: "none", people: {} }, accessFromVisibility(created.visibility))) {
        return json(res, 403, { error: BOT_SHARING_OFF_ERROR, code: "bot_sharing_off" });
      }
      // Checked again beside the synchronous write: an await above let another request take the same id.
      if (kept.id && "error" in keptBotIds(kept, store)) return json(res, 409, { error: "a bot with this id already exists here" });
      // A bot moved in from another computer keeps its own look; a new one named no look starts in a fresh one.
      const fresh = kept.id || settings.color || settings.mascotBody || profile.patch.look || profile.patch.takoBody ? undefined : freshLook(store.bots);
      const name = typeof profile.patch.name === "string" && !kept.id ? takeImportName(profile.patch.name, new Set(store.bots.map((other) => other.name.toLowerCase())), 80) : profile.patch.name;
      const bot = store.createBot({ ...profile.patch, ...(name === undefined ? {} : { name }), soul: settings.soul, section, modelSelection: selection,
        toolScope: settings.toolScope ?? undefined, color: settings.color ?? fresh?.color, mascotBody: settings.mascotBody ?? fresh?.mascotBody,
        ...(fresh ? { look: fresh.look, takoBody: fresh.takoBody } : {}),
        ...(created?.ok ? { visibility: created.visibility } : {}) },
        // `greeting: false`: the chat starts empty, as Grok Bot's new chat is; the app's Create New Bot asks for that.
        kept.id ? { ...kept, seedMessages: false } : body.greeting === false ? { seedMessages: false } : {});
      const createdRoutines: Array<{ id: string; enabled: boolean }> = [];
      const skillsBefore = appSkills();
      try {
        const { chiefOfStaff: _chief, toolScope: _toolScope, ...ordinary } = settings;
        store.patchBot(bot.id, {
          // Store creation completed the workspace defaults (effort included): the rest of the template must not undo them.
          ...ordinary, name: bot.name, section, modelSelection: bot.modelSelection,
          ...(body.modelSelection !== undefined ? { modelChosen: true as const } : {}),
          mascotExpression: ordinary.mascotExpression ?? undefined,
          avatarUrl: ordinary.avatarUrl || undefined,
          computer: ordinary.computer ?? undefined, cwd: checkedCwd.cwd ?? undefined,
          peers: ordinary.peers ?? undefined, mcpServers: ordinary.mcpServers ?? undefined, mcpServersOff: ordinary.mcpServersOff ?? undefined,
          browserProfile: ordinary.browserProfile || undefined,
          autoApprove: ordinary.approvalMode === "auto",
        });
        const presetSkills = new Set(preset?.preset.skills ?? []);
        const presetNotes = new Set(Object.keys(preset?.preset.seed?.memory ?? {}));
        for (const [file, text] of Object.entries(template.memory)) {
          if (presetNotes.has(file)) continue;
          importMemoryText(bot.id, file, text, memoryDate());
        }
        if (preset) {
          applyPresetToBot(bot, preset, {
            store,
            skills,
            memory: { writeIndex: (botId, text) => importMemoryText(botId, "MEMORY.md", text, memoryDate()), writeTopic: (botId, name, text) => importMemoryText(botId, `memory/${name}`, text, memoryDate()) },
          });
        }
        for (const skill of template.skills) {
          if (presetSkills.has(skill.name)) continue;
          const parsed = parseSkillMd(skill.text);
          if ("error" in parsed || parsed.name !== skill.name) throw Object.assign(new Error("Skill name does not match its contents"), { status: 400 });
          const added = skills.addForBot(bot, { text: { skillMd: skill.text, files: [] }, source: skill.source, nameSuffix: bot.name, trusted: skill.enabled }, skill.enabled);
          if ("error" in added) throw Object.assign(new Error(added.error), { status: 422 });
        }
        for (const routine of template.routines) {
          const created = routines!.create({ ...routine, botId: bot.id, enabled: false });
          createdRoutines.push({ id: created.id, enabled: routine.enabled !== false });
        }
      } catch (error) {
        for (const routine of createdRoutines) routines!.remove(routine.id);
        store.deleteBot(bot.id, { livesElsewhere: kept.id !== undefined });
        keepOnlyAppSkills(skillsBefore);
        throw error;
      }
      // Creation is complete: activation errors must not invite a duplicate retry or delete a bot whose routine may have run.
      const warnings: string[] = [];
      if (settings.chiefOfStaff) {
        try {
          store.setChiefOfStaff(bot.id);
        } catch {
          warnings.push("Bot created; review its Chief of Staff setting before delegating work.");
        }
      }
      for (const routine of createdRoutines) if (routine.enabled) {
        try { routines!.update(routine.id, { enabled: true }); }
        catch { warnings.push(`Bot created; routine ${routine.id} could not be activated.`); }
      }
      deps.personaliseSetupCard?.(bot);
      return json(res, 201, {
        ...(warnings.length ? { warnings } : {}),
        bot: {
          ...wireBot(bot),
          messages: store.messagesFor(bot.threadId),
          activeLeafId: store.activeLeaf(bot.threadId),
        },
      });
    }
    return PASS;
  };
}
