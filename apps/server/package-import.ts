// Packages are untrusted: import only adds new records, sets every privilege-bearing field itself, and rolls back on any failure.
import { randomUUID } from "node:crypto";

import { mcpServerNameError, MAX_MCP_SERVERS, parseStoredMcpServer } from "./mcp-registry.ts";
import type { PresetRegistry } from "./presets.ts";
import type { Routine, RoutineInput, RoutineManager } from "./routines.ts";
import { appSkills, keepOnlyAppSkills } from "./app-skills/list.ts";
import type { AppSkillsHost } from "./host/app-skills.ts";
import type { BotRecord, Store } from "./store.ts";
import { importedMemberProfile, type ParsedTeamManifest, type TeamManifestMember } from "./team-manifest.ts";
import { chiefTaken } from "../../packages/shared/one-chief.ts";
import { takeImportName } from "../../packages/shared/import-name.ts";
import { decodeBase64, type PackageAgent, type PackageDocument } from "../../packages/shared/package-format.ts";
import type { ModelSelection, InstalledPackageMetadata } from "../../packages/shared/wire.ts";

export const NO_BOTS_MESSAGE = "This package has no bots. Add it from your organization's shelf, or update Tako.";
export const NO_PRESETS_MESSAGE = "This file has no bots or preset bots to add. Its skills can be added from your organization's shelf.";

export type PackageImportErrorCode = "no_bots";

export class PackageImportError extends Error {
  readonly status = 400;
  readonly code: PackageImportErrorCode;
  constructor(code: PackageImportErrorCode, message: string) {
    super(message);
    this.name = "PackageImportError";
    this.code = code;
  }
}

export type ImportSkipReason =
  | "presets_not_supported_yet"
  | "too_many_connections"
  | "connection_invalid"
  | "run_limit_adjusted"
  | "too_many_presets";

export interface ImportSkip { part: string; reason: ImportSkipReason }

export interface PackageImportDeps {
  store: Store;
  routines: Pick<RoutineManager, "create" | "remove">;
  skills: Pick<AppSkillsHost, "addForBot">;
  memory: {
    writeIndex(botId: string, text: string): void;
    writeTopic(botId: string, name: string, text: string): void;
  };
  mcp: {
    servers(): Readonly<Record<string, unknown>>;
    persist(next: Record<string, unknown>): void;
  };
  images: { save(bytes: Uint8Array, mime: string): string };
  broadcast?: (event: { kind: "bot"; bot: BotRecord }) => void;
  defaultSelection: () => ModelSelection;
  presets?: PresetRegistry;
}

export interface PackageImportOptions {
  mode: "add" | "project";
  cwd?: string | null;
}

export interface PackageImportResult {
  alreadyAdded: false;
  installId?: string;
  name: string;
  section: string;
  bots: BotRecord[];
  routines: Routine[];
  offeredSkills: string[];
  renamedSkills: Record<string, string>;
  connections: Array<{ key: string; name: string; label: string }>;
  skipped: ImportSkip[];
  brief: boolean;
  notes: number;
  presets?: Array<{ id: string; key: string; name: string }>;
}

export type ImportResult = PackageImportResult | { alreadyAdded: true; installId: string };

/** The category of a package that moves a bot in from another app: its id names that bot, so it is added once. */
export const MOVED_IN_CATEGORY = "Imported";

export function memberFromAgent(agent: PackageAgent): TeamManifestMember {
  return {
    key: agent.key,
    name: agent.name,
    title: agent.title ?? "",
    description: agent.description ?? "",
    ...(agent.soul !== undefined ? { soul: agent.soul } : {}),
    appearance: {
      color: agent.appearance.color,
      ...(agent.appearance.mascotExpression ? { mascotExpression: agent.appearance.mascotExpression } : {}),
      ...(agent.appearance.mascotBody ? { mascotBody: agent.appearance.mascotBody } : {}),
      ...(agent.appearance.look ? { look: agent.appearance.look } : {}),
      ...(agent.appearance.takoBody ? { takoBody: agent.appearance.takoBody } : {}),
    },
  };
}

/** Never an existing or reserved name, so a slot can never bind to credentials already here. */
function freeServerName(key: string, taken: Readonly<Record<string, unknown>>): string | null {
  for (let n = 1; n < 100; n += 1) {
    const name = n === 1 ? key : `${key}-${n}`;
    if (name.length > 32) return null;
    if (mcpServerNameError(name) || Object.hasOwn(taken, name)) continue;
    return name;
  }
  return null;
}

type ImportSource =
  | { kind: "package"; document: PackageDocument }
  | { kind: "manifest"; manifest: ParsedTeamManifest };

export function importPackageDocument(
  document: PackageDocument,
  options: PackageImportOptions,
  deps: PackageImportDeps,
): ImportResult {
  const pkg = document.package;
  const library = !pkg.agents.length || !pkg.team;
  if (library && !deps.presets) throw new PackageImportError("no_bots", NO_BOTS_MESSAGE);
  if (library) return importLibraryFile(document, deps.presets!);
  const moved = pkg.category === MOVED_IN_CATEGORY
    ? deps.store.bots.find((bot) => !bot.hidden && bot.installedPackage?.source === "file" && bot.installedPackage.id === pkg.id)?.installedPackage
    : undefined;
  if (moved) return { alreadyAdded: true, installId: moved.installId ?? pkg.id };
  return runImport({ kind: "package", document }, options, deps);
}

function importLibraryFile(document: PackageDocument, presets: PresetRegistry): PackageImportResult {
  const pkg = document.package;
  if (!pkg.presets?.length) throw new PackageImportError("no_bots", NO_PRESETS_MESSAGE);
  const installId = randomUUID();
  const registered = presets.register(document, installId);
  return {
    alreadyAdded: false, installId, name: pkg.name, section: "", bots: [], routines: [], renamedSkills: {},
    offeredSkills: (pkg.skills?.entries ?? []).map((skill) => skill.name), connections: [],
    skipped: registered.skipped, brief: false, notes: 0, presets: [...registered.added, ...registered.existing],
  };
}

export function importTeamManifest(
  manifest: ParsedTeamManifest,
  options: PackageImportOptions,
  deps: PackageImportDeps,
): PackageImportResult {
  return runImport({ kind: "manifest", manifest }, options, deps);
}

function runImport(source: ImportSource, options: PackageImportOptions, deps: PackageImportDeps): PackageImportResult {
  const { store } = deps;
  const pkg = source.kind === "package" ? source.document.package : null;
  const name = pkg?.name ?? (source.kind === "manifest" ? source.manifest.team.name : "");
  const teamName = pkg?.team?.name ?? name;
  const installId = pkg ? randomUUID() : undefined;
  const members = pkg
    ? pkg.agents.map((agent) => ({ member: memberFromAgent(agent), agent }))
    : (source as { manifest: ParsedTeamManifest }).manifest.team.members.map((member) => ({ member, agent: undefined }));
  const importedBots: BotRecord[] = [];
  const createdRoutines: Routine[] = [];
  const createdServers: string[] = [];
  const createdPresets: string[] = [];
  const skipped: ImportSkip[] = [];
  const takenNames = new Set(store.bots.map((bot) => bot.name.trim().toLowerCase()));
  const botIds = new Map<string, string>();
  const renamedSkills: Record<string, string> = {};
  const skillsBefore = appSkills();
  let section: string | undefined;
  let notes = 0;
  try {
    const selection = deps.defaultSelection();
    const existingSections = new Set(
      [...store.sections, ...store.bots.map((bot) => bot.section)]
        .filter((value): value is string => Boolean(value?.trim()))
        .map((value) => value.trim().toLowerCase()),
    );
    // Always a new section: never merge into an existing one or replace its Chief.
    section = takeImportName(teamName, existingSections, 60);

    const serverForKey = new Map<string, string>();
    const connections: PackageImportResult["connections"] = [];
    if (pkg?.connections?.length) {
      const next: Record<string, unknown> = { ...deps.mcp.servers() };
      for (const connection of pkg.connections) {
        const part = `connections[${connection.key}]`;
        if (Object.keys(next).length >= MAX_MCP_SERVERS) {
          skipped.push({ part, reason: "too_many_connections" });
          continue;
        }
        const serverName = freeServerName(connection.key, next);
        const server = {
          type: connection.mcp.transport,
          url: connection.mcp.url,
          ...(connection.mcp.valueNames.length ? { headers: Object.fromEntries(connection.mcp.valueNames.map((header) => [header, ""])) } : {}),
          enabled: false,
        };
        if (!serverName || !parseStoredMcpServer(serverName, server).ok) {
          skipped.push({ part, reason: "connection_invalid" });
          continue;
        }
        next[serverName] = server;
        createdServers.push(serverName);
        serverForKey.set(connection.key, serverName);
        connections.push({ key: connection.key, name: serverName, label: connection.label });
      }
      if (createdServers.length) deps.mcp.persist(next);
    }

    const playbookByKey = new Map((pkg?.playbooks ?? []).map((playbook) => [playbook.key, playbook]));
    const skillByName = new Map((pkg?.skills?.entries ?? []).map((skill) => [skill.name, skill]));
    for (const { member, agent } of members) {
      // importedMemberProfile is the authority boundary: persona fields only.
      const created = store.createBot(
        {
          ...importedMemberProfile(member, takenNames),
          modelSelection: selection,
          section,
        },
        { seedMessages: false },
      );
      importedBots.push(created);
      botIds.set(member.key, created.id);
      const playbooks = (agent?.playbooks ?? []).flatMap((key) => {
        const playbook = playbookByKey.get(key);
        return playbook ? [{ ...playbook }] : [];
      });
      let avatar: Partial<Pick<BotRecord, "avatarUrl" | "avatarCrop">> = {};
      if (agent?.appearance.avatar) {
        const bytes = decodeBase64(agent.appearance.avatar.data);
        if (!bytes) throw new Error(`The picture for ${member.name} could not be read`);
        avatar = { avatarUrl: deps.images.save(bytes, agent.appearance.avatar.mime), avatarCrop: agent.appearance.avatar.crop };
      }
      const installed: InstalledPackageMetadata | undefined = pkg
        ? {
            id: pkg.id,
            name: pkg.name,
            release: pkg.release,
            requiredApps: pkg.requirements.apps.map((app) => ({ ...app })),
            source: "file",
            installId,
            agentKey: member.key,
            ...(agent?.approval ? { suggestedApproval: agent.approval } : {}),
          }
        : undefined;
      // No connected apps (absence would mean allowed) and no approval level: an imported bot starts at the defaults.
      store.patchBot(created.id, {
        composio: false,
        connectorTools: {},
        // The publisher's choice, with no card: recording only keeps evidence in this workspace.
        ...(agent?.recordBrowserSteps === true ? { recordBrowserSteps: true } : {}),
        ...(playbooks.length ? { playbooks } : {}),
        ...(installed ? { installedPackage: installed } : {}),
        mcpServers: (agent?.connections ?? []).flatMap((key) => serverForKey.has(key) ? [serverForKey.get(key)!] : []),
        ...avatar,
      });
      for (const skillName of agent?.skills ?? []) {
        const skill = skillByName.get(skillName);
        if (!skill) throw new Error(`Package skill "${skillName}" is unavailable`);
        const added = deps.skills.addForBot(created, { text: { skillMd: skill.instructions, files: [] }, nameSuffix: pkg!.id, source: skill.source ?? `package:${pkg!.id}` }, false);
        if ("error" in added) throw new Error(`Package skill "${skillName}" could not be imported: ${added.error}`);
        if (added.name !== skillName) renamedSkills[skillName] = added.name;
      }
      for (const [path, text] of Object.entries(agent?.seed?.memory ?? {})) {
        if (path === "MEMORY.md") deps.memory.writeIndex(created.id, text);
        else deps.memory.writeTopic(created.id, path.slice("memory/".length), text);
        notes += 1;
      }
    }

    for (const routine of pkg?.routines ?? []) {
      let timeoutMinutes = routine.timeoutMinutes;
      if (timeoutMinutes !== undefined && (timeoutMinutes < 5 || timeoutMinutes > 240)) {
        timeoutMinutes = Math.min(240, Math.max(5, timeoutMinutes));
        skipped.push({ part: `routines[${routine.key}].timeoutMinutes`, reason: "run_limit_adjusted" });
      }
      const input: RoutineInput = {
        name: routine.name,
        prompt: routine.prompt,
        botId: botIds.get(routine.agent)!,
        runOn: routine.runOn,
        enabled: false,
        schedule: routine.schedule,
        durationMinutes: routine.durationMinutes,
        ...(timeoutMinutes === undefined ? {} : { timeoutMinutes }),
        ...(routine.catchUpMinutes === undefined ? {} : { catchUpMinutes: routine.catchUpMinutes }),
        ...(routine.overlap ? { overlap: routine.overlap } : {}),
        ...(routine.continuity ? { continuity: true } : {}),
        ...(routine.runOnStartup ? { runOnStartup: true } : {}),
      };
      const created = deps.routines.create(input);
      createdRoutines.push(created);
    }

    // the leader leads as Chief only where nobody is Chief yet: one per workspace, and an import never demotes the person's
    const leader = pkg?.team?.leader ? store.bot(botIds.get(pkg.team.leader)!) : undefined;
    if (leader && !chiefTaken(store.bots, leader.id)) store.setChiefOfStaff(leader.id);
    let presets: PackageImportResult["presets"];
    if (source.kind === "package" && deps.presets && pkg?.presets?.length) {
      const registered = deps.presets.register(source.document, installId!);
      createdPresets.push(...registered.added.map((preset) => preset.id));
      skipped.push(...registered.skipped);
      presets = [...registered.added, ...registered.existing];
    } else for (const preset of pkg?.presets ?? []) skipped.push({ part: `presets[${preset.key}]`, reason: "presets_not_supported_yet" });

    if (!pkg && options.mode === "project" && options.cwd) for (const bot of importedBots) store.patchBot(bot.id, { cwd: options.cwd });

    const referenced = new Set((pkg?.agents ?? []).flatMap((agent) => agent.skills ?? []));
    const bots = importedBots.map((bot) => store.bot(bot.id)!);
    for (const bot of bots) deps.broadcast?.({ kind: "bot", bot });
    return {
      alreadyAdded: false,
      ...(installId ? { installId } : {}),
      name,
      section,
      bots,
      routines: createdRoutines,
      renamedSkills,
      offeredSkills: (pkg?.skills?.entries ?? []).filter((skill) => !referenced.has(skill.name)).map((skill) => skill.name),
      connections,
      skipped,
      brief: false,
      notes,
      ...(presets ? { presets } : {}),
    };
  } catch (error) {
    for (const routine of createdRoutines) deps.routines.remove(routine.id);
    for (const bot of importedBots) store.deleteBot(bot.id);
    keepOnlyAppSkills(skillsBefore);
    deps.presets?.remove(createdPresets);
    if (createdServers.length) {
      const next: Record<string, unknown> = { ...deps.mcp.servers() };
      for (const serverName of createdServers) delete next[serverName];
      deps.mcp.persist(next);
    }
    if (section && store.sections.includes(section)) store.changeEmptySection(section, null);
    throw error;
  }
}
