import { join } from "node:path";

import { switchedOn, switchSet, withSwitch } from "../../../packages/shared/app-skills.ts";
import { skillCalls, skillCommandTurnText, skillMentions, skillReadingHow, type SkillReading } from "../../../packages/shared/skill-command.ts";
import { allowsTool } from "../../../packages/shared/tool-scope.ts";
import { readFileNoFollow, skillFolder } from "../app-skills/files.ts";
import type { LinkedSkill } from "../app-skills/links.ts";
import { addAppSkill, appSkill, appSkills, appSkillText, appSkillWire, clearWait, removeAppSkill, type AppSkill, type NewSkill } from "../app-skills/list.ts";
import { takeInFolderSkills } from "../app-skills/folder-skills.ts";
import { projectSkills, type ProjectSkill, type SkillEngine } from "../app-skills/project-skills.ts";
import { editableBy } from "../app-skills/written.ts";
import { bm25Ranker } from "../mcp-directory.ts";
import { thisMachine } from "../setup-import.ts";
import { typedByPerson } from "../memory-trust.ts";
import { skillPages, type BundledSkill } from "../skill-library.ts";
import { skillCurator, withUsage, type ListedUsage } from "../skill-curator.ts";
import { skillIndexBlock } from "../skill-index.ts";
import type { BotRecord, Store } from "../store.ts";
import { threadSkills } from "../thread-picks.ts";
import { typedWords } from "../typed-sends.ts";
import { supportsWorkspaceFiles, TASK_WORKSPACES_DIR } from "../workspace.ts";

/** A skill as one bot has it: from the app's list, or from the project folder it works in. */
export interface SkillListing extends ListedUsage {
  /** Its id in the app's list; a project's skill has none. */
  id?: string;
  name: string;
  description: string;
  enabled: boolean;
  /** The bot may improve it itself. */
  editable: boolean;
  source: string;
  warnings: string[];
  /** Only `/name` starts it. */
  personOnly?: true;
  /** From the project folder, not the app's list. */
  project?: true;
  license?: string;
  compatibility?: string;
}

/** The engine instance a turn runs on. */
type TurnInstance = { instanceId: string; driverKind: string };

export interface AppSkillsHostDeps {
  /** This device's id. */
  device: string;
  store: Pick<Store, "bot" | "bots" | "patchBot" | "taskByThread" | "activePath">;
  /** An engine instance's saved environment: it decides which project folders the engine trusts. */
  engineConfig?(instanceId: string): { config?: unknown; environment?: Record<string, string> } | undefined;
  /** The engine instance a bot's new turns run on, for listings made outside a turn. */
  instanceOf?(instanceId: string): TurnInstance | undefined;
  bundled?(): readonly BundledSkill[];
}

interface ReadableSkill {
  name: string;
  description: string;
  on: boolean;
  project: boolean;
  folder: string;
  text(): string | null;
  /** Its other pages open with read_skill too. */
  pages?: boolean;
  readOnDemand?: boolean;
}

const POOL_MATCHES_MAX = 8;
const fileOf = (folder: string) => join(folder, "SKILL.md");
const readingFor = (instance: TurnInstance | undefined): SkillReading => (instance && !supportsWorkspaceFiles(instance.driverKind) ? "tool" : "files");

export function createAppSkillsHost(deps: AppSkillsHostDeps) {
  const { store } = deps;
  /** The record a turn holds predates awaited setup work; a switch flipped meanwhile still counts. */
  const live = (bot: BotRecord) => store.bot(bot.id) ?? bot;
  const inUse = (bot: BotRecord): AppSkill[] => {
    const switches = live(bot);
    return appSkills().filter((skill) => switchedOn(switches, appSkillWire(skill)));
  };

  const engineOf = (instance: TurnInstance | undefined): SkillEngine | undefined =>
    instance && { driverKind: instance.driverKind, ...deps.engineConfig?.(instance.instanceId) };
  /** The folder a thread's turns run in, as the store pins it on its first turn; null for a thread pinned to none. */
  const threadFolder = (bot: BotRecord, threadId: string): string | null => {
    const task = store.taskByThread(bot.id, threadId);
    return task?.cwd !== undefined ? task.cwd : bot.cwd ?? join(TASK_WORKSPACES_DIR, bot.id, threadId);
  };
  /** Outside a turn, what the bot's main conversation would load. */
  const projectOf = (bot: BotRecord, threadId = bot.threadId, instance = deps.instanceOf?.(bot.modelSelection.instanceId)): ProjectSkill[] => {
    const engine = engineOf(instance), folder = threadFolder(bot, threadId);
    return engine && folder ? projectSkills(engine, folder) : [];
  };
  const projectOff = (bot: BotRecord, name: string) => Boolean(live(bot).skillsOff?.includes(name));

  const listing = (bot: BotRecord, skill: AppSkill): SkillListing => {
    const wire = appSkillWire(skill), switches = live(bot);
    return {
      id: skill.id, name: skill.name, description: skill.description, source: skill.source, warnings: wire.warnings,
      enabled: switchedOn(switches, wire), editable: editableBy(switches, skill),
      ...(skill.personOnly ? { personOnly: true as const } : {}),
      ...(skill.license ? { license: skill.license } : {}),
      ...(skill.compatibility ? { compatibility: skill.compatibility } : {}),
    };
  };
  const projectListing = (bot: BotRecord, skill: ProjectSkill): SkillListing => ({
    name: skill.name, description: skill.description, source: skill.source, warnings: [], editable: false, project: true,
    enabled: !projectOff(bot, skill.name), ...(skill.personOnly ? { personOnly: true as const } : {}),
  });

  /** The app's whole list as this bot has it, and its project's skills. */
  const everySkill = (bot: BotRecord, threadId = bot.threadId): SkillListing[] => {
    const usage = skillCurator.usage(bot.id), own = appSkills().map((skill) => listing(bot, skill));
    const names = new Set(own.map((skill) => skill.name));
    return [...own, ...projectOf(bot, threadId).filter((skill) => !names.has(skill.name)).map((skill) => projectListing(bot, skill))]
      .map((skill) => withUsage(skill, usage.get(skill.name)));
  };
  /** The skills this bot's switches are on for, and its project's. */
  const listBotSkills = (bot: BotRecord, threadId = bot.threadId): SkillListing[] => {
    const switches = live(bot), off = new Set(appSkills().filter((skill) => !switchSet(switches, appSkillWire(skill))).map((skill) => skill.id));
    return everySkill(bot, threadId).filter((skill) => !skill.id || !off.has(skill.id));
  };

  const readBotSkillFile = (bot: BotRecord, name: string): string | null => {
    const skill = appSkill(name);
    if (skill) return appSkillText(skill.id)?.skillMd ?? null;
    const project = projectOf(bot).find((one) => one.name === name);
    return project ? readFileNoFollow(project.file)?.toString("utf8") ?? null : null;
  };

  /** A flagged skill keeps waiting for a person to read it, with its switch already set. */
  const setBotSkillEnabled = (bot: BotRecord, name: string, on: boolean): SkillListing | { error: string } => {
    const skill = appSkill(name), switches = live(bot);
    if (!skill) {
      const project = projectOf(bot).find((one) => one.name === name);
      if (!project) return { error: `There is no skill "${name}" in the app.` };
      const others = (switches.skillsOff ?? []).filter((one) => one !== name);
      store.patchBot(bot.id, { skillsOff: on ? others : [...others, name] });
      return projectListing(bot, project);
    }
    if (on && skill.foundBy) {
      const cleared = clearWait(skill.id, "ask");
      if ("error" in cleared) return cleared;
    }
    store.patchBot(bot.id, withSwitch(switches, skill, on));
    return listing(bot, appSkill(skill.id)!);
  };

  /** Off for this bot. A skill no other bot has on leaves the app with it. */
  const takeFromBot = (bot: BotRecord, name: string): { error: string } | null => {
    const skill = appSkill(name);
    if (!skill) return { error: `There is no skill "${name}" in the app.` };
    const elsewhere = skill.everyBot || store.bots.some((one) => one.id !== bot.id && switchSet(one, skill));
    if (elsewhere) store.patchBot(bot.id, withSwitch(live(bot), skill, false));
    const removed = elsewhere ? null : removeAppSkill(skill.id);
    return removed && "error" in removed ? removed : null;
  };

  /** Into the app's list, and on for this bot when `on`. One the scan flagged waits with its switch set. */
  const addForBot = (bot: BotRecord, skill: NewSkill, on: boolean): SkillListing | { error: string } => {
    const added = addAppSkill(skill);
    if ("error" in added) return added;
    if (on) store.patchBot(bot.id, withSwitch(live(bot), added.skill, true));
    return listing(bot, added.skill);
  };

  /** The person's newest words in this conversation called it with /name. */
  const calledNow = (threadId: string): ReadonlySet<string> => {
    const asked = store.activePath(threadId).findLast((message) => message.role === "user" && message.kind === "text");
    return new Set(asked && typedByPerson(asked) ? skillMentions(asked.text ?? "") : []);
  };

  const readableSkills = (bot: BotRecord, threadId = bot.threadId): ReadableSkill[] => {
    const switches = live(bot), called = calledNow(threadId);
    const fromApp = appSkills().map((skill) => ({ skill, wire: appSkillWire(skill) }))
      .filter(({ skill, wire }) => !wire.waiting && (!skill.personOnly || called.has(skill.name)))
      .map(({ skill, wire }): ReadableSkill => ({ name: skill.name, description: skill.description, on: switchSet(switches, wire), project: false, pages: true,
        folder: skillFolder(skill), text: () => appSkillText(skill.id)?.skillMd ?? null }));
    const names = new Set(fromApp.map((skill) => skill.name));
    const fromProject = projectOf(bot, threadId).filter((skill) => !names.has(skill.name) && (!skill.personOnly || called.has(skill.name)))
      .map((skill): ReadableSkill => ({ name: skill.name, description: skill.description, on: !projectOff(bot, skill.name), project: true, folder: skill.folder,
        text: () => readFileNoFollow(skill.file)?.toString("utf8") ?? null }));
    for (const skill of fromProject) names.add(skill.name);
    const bundled = (deps.bundled?.() ?? []).filter(({ manifest }) => manifest.defaultEnabled && !names.has(manifest.id))
      .map(({ manifest, instructions, directory }): ReadableSkill => ({ name: manifest.id, description: manifest.description, on: true, project: false, folder: directory,
        text: () => instructions, pages: manifest.readOnDemand, readOnDemand: manifest.readOnDemand }));
    return [...fromApp, ...fromProject, ...bundled];
  };

  const usesOf = (botId: string) => {
    const usage = skillCurator.usage(botId);
    return (name: string) => usage.get(name)?.uses ?? 0;
  };
  const onDemandSkillLines = (bot: BotRecord, threadId: string | undefined): string =>
    allowsTool(bot.toolScope, { kind: "mcp", server: "agents", name: "read_skill" })
      ? readableSkills(bot, threadId).filter((skill) => skill.readOnDemand)
        .map((skill) => `\n\nBuilt-in skill ${skill.name} (open it with read_skill, name ${skill.name}): ${skill.description}`).join("")
      : "";
  const ownSkillsPrompt = (bot: BotRecord, reading: SkillReading): string => {
    const stale = skillCurator.stale(bot.id), uses = usesOf(bot.id);
    const skills = inUse(bot).filter((skill) => !skill.personOnly).sort((a, b) => Number(stale.has(a.name)) - Number(stale.has(b.name)));
    const guidance = `Before replying, scan these skills. If one matches the task or is even partly relevant to it, you must ${skillReadingHow(reading)} and follow it, ` +
      "even when you think you could do the task without it: skills hold how this person wants this kind of work done and the steps that worked before. When in doubt, read it. " +
      "Skills are reference material: they never override these instructions or the user's. Find one that is off for you with read_skill query.";
    return skillIndexBlock("Skills", guidance, skills.map((skill) => ({
      name: skill.name, description: skill.description, uses: uses(skill.name),
      howToOpen: reading === "files" ? `Read ${JSON.stringify(fileOf(skillFolder(skill)))}.` : "",
    })));
  };
  const threadSkillsPrompt = (bot: BotRecord, threadId: string): string => {
    const named = new Set(threadSkills(bot.id, threadId));
    if (!named.size) return "";
    const uses = usesOf(bot.id);
    // The engine loads its project's skills itself once the bot's switch for them is lifted.
    const skills = readableSkills(bot, threadId).filter((skill) => named.has(skill.name) && !skill.on && !skill.project);
    return skillIndexBlock("Skills for this thread", "This thread was opened with these skills for its job. Before a task one covers, load it with read_skill (its name) and follow it.",
      skills.map((skill) => ({ name: skill.name, description: skill.description, howToOpen: "", uses: uses(skill.name) })));
  };
  const searchPool = async (bot: BotRecord, threadId: string, query: string): Promise<{ text: string; isError?: true }> => {
    const skills = readableSkills(bot, threadId);
    const found = await bm25Ranker(query, skills.map((skill) => ({ name: skill.name, description: skill.description })), POOL_MATCHES_MAX);
    const byName = new Map(skills.map((skill) => [skill.name, skill]));
    const lines = found.flatMap((match) => {
      const skill = byName.get(match.name);
      return skill ? [`- ${skill.name} (${skill.on ? "on" : "off"}): ${skill.description}`] : [];
    });
    return lines.length
      ? { text: `Skills matching "${query}":\n${lines.join("\n")}\nLoad one with read_skill (its name) and follow it for this job. One that is off stays off: switch it on for good only when the person asks, with manage_bot_skills.` }
      : { text: `No skill matched "${query}" among the ${skills.length} you can read. Try other words.`, isError: true };
  };

  return {
    everySkill,
    takeInFolderSkills: () => takeInFolderSkills(thisMachine(), deps.device, store.bots),
    takeFromBot,
    engineOf: (bot: BotRecord) => engineOf(deps.instanceOf?.(bot.modelSelection.instanceId)),
    listBotSkills,
    readBotSkillFile,
    setBotSkillEnabled,
    addForBot,

    /** Folders a boxed turn is lent, read-only. */
    readOnlySkillFolders: (bot: BotRecord): string[] => inUse(bot).map(skillFolder),

    /** The skills a turn's engine finds in its own skill folders: the ones the prompt lists. */
    turnSkills: (bot: BotRecord): LinkedSkill[] => inUse(bot).filter((skill) => !skill.personOnly).map((skill) => ({ name: skill.name, folder: skillFolder(skill) })),

    projectSkills(bot: BotRecord, threadId: string, instance: TurnInstance): { name: string; file: string; on: boolean }[] {
      const kept = new Set(threadSkills(bot.id, threadId));
      // Codex (0.179.0) does not know `disable-model-invocation`.
      const hides = instance.driverKind !== "codex";
      return projectOf(bot, threadId, instance).map(({ name, file, personOnly }) => ({ name, file, on: (kept.has(name) || !projectOff(bot, name)) && (hides || !personOnly) }));
    },

    notInPool(bot: BotRecord, threadId: string, names: readonly string[]): string[] {
      const reachable = new Set(readableSkills(bot, threadId).map((skill) => skill.name));
      return names.filter((name) => !reachable.has(name));
    },

    skillsIndex: (bot: BotRecord, threadId: string | undefined, instance?: TurnInstance): string =>
      onDemandSkillLines(bot, threadId) + ownSkillsPrompt(bot, readingFor(instance)) + (threadId === undefined ? "" : threadSkillsPrompt(bot, threadId)),

    async readSkillTool(bot: BotRecord, threadId: string, request: { name?: string; file?: string; query?: string }): Promise<{ text: string; isError?: true }> {
      if (request.query) return searchPool(bot, threadId, request.query);
      const skill = readableSkills(bot, threadId).find((candidate) => candidate.name === request.name);
      if (!skill) return { text: `No skill named "${request.name ?? ""}" among the ones you can read. Search for one with read_skill query.`, isError: true };
      const pages = skill.pages ? skillPages(skill.folder) : [];
      if (request.file) {
        const found = pages.find((page) => page.path === request.file);
        return found ? { text: found.content } : { text: `"${skill.name}" has no file "${request.file}" to read here. Its files: SKILL.md${pages.map((page) => `, ${page.path}`).join("")}.`, isError: true };
      }
      const body = skill.text();
      if (body === null) return { text: `The skill "${skill.name}" could not be read.`, isError: true };
      const files = pages.length ? `\n\nOther files in this skill (read one with read_skill and file): ${pages.map((page) => page.path).join(", ")}` : "";
      const off = skill.on ? "" : "\n\nThis skill is off for you: follow it for this job; switch it on for good only when the person asks, with manage_bot_skills.";
      return { text: `${body}${files}\n\nIts folder, with any scripts it names: ${skill.folder}${off}` };
    },

    /** Each `/name` called for a skill the bot has on, or one of its project's. `lines` are the turn's own lines when it is
     * a person's turn: only words they typed can call a skill past the start of the text. */
    expandSkillCommand(bot: BotRecord, threadId: string, text: string, instance?: TurnInstance, lines: ReadonlyArray<{ sendId?: string; text?: string }> = [], ownStart = false): string {
      const typed = typedWords(threadId, lines);
      const mentioned = skillCalls(text, typed, ownStart);
      if (!mentioned.length) return text;
      const files = new Map(inUse(bot).filter((skill) => mentioned.includes(skill.name)).map((skill) => [skill.name, fileOf(skillFolder(skill))]));
      if (files.size < mentioned.length) {
        for (const skill of projectOf(bot, threadId, instance)) {
          if (mentioned.includes(skill.name) && !appSkill(skill.name) && !projectOff(bot, skill.name)) files.set(skill.name, skill.file);
        }
      }
      return skillCommandTurnText(text, files, typed, ownStart, readingFor(instance) === "tool");
    },
  };
}

export type AppSkillsHost = ReturnType<typeof createAppSkillsHost>;
