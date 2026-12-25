import { parseBotPackage, type BotPackageDefinition, type BotPackagePlaybook, type BotPackageSkill, type ParsedBotPackage } from "./bot-package.ts";
import type { Routine } from "./routines.ts";
import type { BotRecord, InstalledPlaybook } from "./store.ts";
import type { PackageRoutineSchedule } from "../../packages/shared/package-format.ts";

function portableKey(value: string, fallback: string, used: Set<string>): string {
  const stem = value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || fallback;
  let key = stem;
  for (let suffix = 2; used.has(key); suffix++) key = `${stem}-${suffix}`;
  used.add(key);
  return key;
}

function samePlaybook(a: InstalledPlaybook, b: BotPackagePlaybook): boolean {
  return a.name === b.name && a.summary === b.summary && a.instructions === b.instructions &&
    a.triggers.join("\n") === b.triggers.join("\n");
}

export interface ExportablePackageSkill extends Omit<BotPackageSkill, "name" | "description"> {
  name: string;
  description: string;
  enabled?: boolean;
}

function sameSkill(a: ExportablePackageSkill, b: ExportablePackageSkill): boolean {
  return a.instructions === b.instructions && a.description === b.description &&
    a.source === b.source && a.license === b.license && a.compatibility === b.compatibility;
}

function assignPlaybooks(bots: readonly BotRecord[], idToKey: ReadonlyMap<string, string>) {
  const playbooks: BotPackagePlaybook[] = [];
  const playbookKeys = new Set<string>();
  const agentPlaybooks = new Map<string, string[]>();
  for (const bot of bots) {
    const agentKey = idToKey.get(bot.id)!;
    const assigned: string[] = [];
    for (const playbook of bot.playbooks ?? []) {
      const existing = playbooks.find((candidate) => candidate.key === playbook.key);
      if (existing && samePlaybook(playbook, existing)) {
        assigned.push(existing.key);
        continue;
      }
      let key = playbook.key;
      if (existing) key = `${agentKey}-${playbook.key}`;
      key = portableKey(key, `${agentKey}-playbook`, playbookKeys);
      if (!playbooks.some((candidate) => candidate.key === key)) playbooks.push({ ...playbook, key });
      assigned.push(key);
    }
    agentPlaybooks.set(bot.id, assigned);
  }
  return { playbooks, agentPlaybooks };
}

function assignSkills(bots: readonly BotRecord[], skillsByBot?: ReadonlyMap<string, readonly ExportablePackageSkill[]>) {
  const packageSkills = new Map<string, ExportablePackageSkill>();
  const agentSkills = new Map<string, string[]>();
  for (const bot of bots) {
    const assignedSkills: string[] = [];
    for (const skill of skillsByBot?.get(bot.id) ?? []) {
      const existing = packageSkills.get(skill.name);
      if (existing && !sameSkill(existing, skill)) {
        throw new Error(`Skill "${skill.name}" has conflicting content across selected bots`);
      }
      if (!existing) {
        const { enabled: _enabled, ...entry } = skill;
        packageSkills.set(skill.name, entry);
      }
      if (!assignedSkills.includes(skill.name)) assignedSkills.push(skill.name);
    }
    agentSkills.set(bot.id, assignedSkills);
  }
  return { packageSkills, agentSkills };
}

function requiredApps(bots: readonly BotRecord[]) {
  const requirements = new Map<string, { slug: string; label: string; reason: string; optional?: boolean }>();
  for (const bot of bots) {
    for (const app of bot.installedPackage?.requiredApps ?? []) {
      if (!requirements.has(app.slug)) requirements.set(app.slug, { ...app });
    }
  }
  return requirements;
}

/** A limit-reset schedule waits for this computer's engine sign-in, so it never travels in a package. */
const portable = (routine: Routine) => routine.schedule.type !== "limit_reset";

function portableSchedule(schedule: Routine["schedule"]): PackageRoutineSchedule {
  if (schedule.type === "limit_reset") throw new Error("A limit-reset schedule is not portable");
  if (schedule.type === "once") return { type: "once", at: schedule.at };
  if (schedule.type === "cron") return { ...schedule };
  if (schedule.type === "interval") {
    return {
      type: "interval",
      everyMinutes: schedule.everyMinutes,
      anchorAt: schedule.anchorAt,
      ...(schedule.weekdays === undefined ? {} : { weekdays: [...schedule.weekdays] }),
      ...(schedule.window === undefined ? {} : { window: { ...schedule.window } }),
      ...(schedule.endsAt === undefined ? {} : { endsAt: schedule.endsAt }),
    };
  }
  return { type: "daily", time: schedule.time, weekdays: [...schedule.weekdays] };
}

/** A workspace definition, never runtime state: no grants, credentials, approvals, transcripts, memory, paths or engines. */
export function createBotPackageExport(input: {
  name: string;
  authorName?: string;
  bots: BotRecord[];
  routines: Routine[];
  skillsByBot?: ReadonlyMap<string, readonly ExportablePackageSkill[]>;
}): ParsedBotPackage {
  const bots = input.bots.filter((bot) => !bot.hidden);
  if (!bots.length) throw new Error("Create a bot before exporting your package");

  const packageKeys = new Set<string>();
  const idToKey = new Map<string, string>();
  for (const [index, bot] of bots.entries()) {
    idToKey.set(bot.id, portableKey(bot.name, `bot-${index + 1}`, packageKeys));
  }

  const { playbooks, agentPlaybooks } = assignPlaybooks(bots, idToKey);
  const { packageSkills, agentSkills } = assignSkills(bots, input.skillsByBot);
  const requirements = requiredApps(bots);

  const routineKeys = new Set<string>();
  const routines: NonNullable<BotPackageDefinition["routines"]> = input.routines.flatMap((routine, index) => {
    if (routine.target === "room-goal" || !portable(routine)) return [];
    const agent = idToKey.get(routine.botId);
    if (!agent) return [];
    return [{
      key: portableKey(routine.name, `routine-${index + 1}`, routineKeys),
      name: routine.name,
      agent,
      prompt: routine.prompt,
      runOn: routine.runOn,
      schedule: portableSchedule(routine.schedule),
      durationMinutes: routine.durationMinutes,
      ...(routine.timeoutMinutes === undefined ? {} : { timeoutMinutes: routine.timeoutMinutes }),
      ...(routine.overlap === "queue" ? { overlap: "queue" as const } : {}),
      enabledAfterInstall: false as const,
    }];
  });

  const id = portableKey(input.name, "dusk-package", new Set());
  const agents: BotPackageDefinition["agents"] = bots.map((bot) => {
    const appearance: BotPackageDefinition["agents"][number]["appearance"] = { color: bot.color };
    if (bot.mascotExpression) appearance.mascotExpression = bot.mascotExpression;
    if (bot.mascotBody) appearance.mascotBody = bot.mascotBody;
    if (bot.look) appearance.look = bot.look;
    if (bot.takoBody) appearance.takoBody = bot.takoBody;
    const agent: BotPackageDefinition["agents"][number] = {
      key: idToKey.get(bot.id)!,
      name: bot.name,
      title: bot.title,
      description: bot.description,
      ...(bot.soul !== undefined ? { soul: bot.soul } : {}),
      appearance,
    };
    const assigned = agentPlaybooks.get(bot.id);
    if (assigned?.length) agent.playbooks = assigned;
    const assignedSkills = agentSkills.get(bot.id);
    if (assignedSkills?.length) agent.skills = assignedSkills;
    return agent;
  });
  const definition: BotPackageDefinition = {
    id,
    release: "1.0.0",
    name: input.name,
    tagline: `A portable Tako setup with ${bots.length} ${bots.length === 1 ? "bot" : "bots"}.`,
    summary: "Exported from Tako. Review the roles, playbooks, connector requirements, and paused routines before sharing or publishing.",
    category: "Community",
    author: { name: input.authorName?.trim() || "Tako user" },
    license: "Unspecified",
    outcomes: ["Recreate this bot setup without copying private runtime state."],
    setupMinutes: Math.min(240, Math.max(2, bots.length + requirements.size * 2)),
    requirements: { apps: [...requirements.values()], capabilities: [] },
    agents,
  };
  const chief = bots.find((bot) => bot.chiefOfStaff);
  if (chief) definition.chiefOfStaff = idToKey.get(chief.id)!;
  if (routines.length) definition.routines = routines;
  if (playbooks.length) definition.playbooks = playbooks;
  if (packageSkills.size) {
    definition.skills = {
      version: 1,
      entries: [...packageSkills.values()].map((skill) => ({ ...skill })),
    };
  }
  return parseBotPackage({
    format: "openmaus.package",
    version: 1,
    package: definition,
  });
}
