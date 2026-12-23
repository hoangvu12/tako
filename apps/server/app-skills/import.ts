import { createHash } from "node:crypto";
import { z } from "zod";

import type { AppSkillWire, ImportableSkill } from "../../../packages/shared/app-skills.ts";
import type { SkillSource } from "../../../packages/shared/setup-import.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import { findSkills, foundSkillText, setupPaths, thisMachine, topLevelJsonMember, type SetupMachine } from "../setup-import.ts";
import { revisionOf, type SkillText } from "./files.ts";
import { readFolderSkill } from "./folder-skills.ts";
import { addAppSkill, appSkill, appSkills, namedSkillText, originSchema, originSuffix, replaceAppSkill, skillTextSchema, type AppSkill } from "./list.ts";

const foundSchema = originSchema.omit({ importedRevision: true }).extend({ revision: originSchema.shape.importedRevision, app: originSchema.shape.app.exclude(["folder"]), name: z.string(), description: z.string(), label: z.string(), uses: z.number().optional() });
type Found = z.infer<typeof foundSchema>;
const placeSchema = originSchema.pick({ app: true, path: true });
type Place = z.infer<typeof placeSchema>;

interface Original { text: SkillText; leftOut: number }

const foundRoute = linkRoute("skills-found", z.object({}), z.object({ skills: z.array(foundSchema) }));
const revisionsRoute = linkRoute("skill-originals", z.object({ places: z.array(placeSchema) }), z.object({ revisions: z.array(z.string().nullable()) }));
const originalRoute = linkRoute("skill-original", placeSchema, z.object({ text: skillTextSchema, leftOut: z.number() }).nullable());

const ANSWER_MS = 3_000;
const usageSchema = z.record(z.string(), z.object({ usageCount: z.number() })).catch({});

/** Claude Code (2.1.304) counts how often each skill was used in ~/.claude.json. */
function claudeCodeUses(machine: SetupMachine): Record<string, { usageCount: number }> {
  const config = setupPaths(machine).tools.find((tool) => tool.format === "claudeJson")!;
  const text = machine.fs.read(config.path, config.max)?.toString("utf8");
  return usageSchema.parse(text === undefined ? {} : topLevelJsonMember(text, "skillUsage"));
}

const idOf = (skill: Pick<Found, "device" | "path">) => createHash("sha256").update(`${skill.device}\0${skill.path}`).digest("hex").slice(0, 16);

const importedFromThere = (one: AppSkill, found: Found) => one.origin?.device === found.device && one.origin.path === found.path;
const sameTextAndName = (one: AppSkill, found: Found) => one.revision === found.revision && one.name.startsWith(found.name);

export interface SkillImportDeps {
  link: Pick<DeviceLink, "id" | "devices" | "call" | "handle">;
  machine?(): SetupMachine;
}
export type UpdateRefusal = { error: string; changedHere?: true };

export function createSkillImport({ link, machine: machineNow = thisMachine }: SkillImportDeps) {
  const others = () => link.devices().filter((device) => !device.self && device.online);

  function foundHere(): Found[] {
    const machine = machineNow(), uses = claudeCodeUses(machine);
    return findSkills(machine).map((skill) => {
      const used = skill.source === "claudeCode" ? uses[skill.name]?.usageCount : undefined;
      return { device: link.id, app: skill.source, path: skill.origins[0]!, revision: revisionOf(foundSkillText(machine, skill).text), name: skill.name, description: skill.description, label: skill.label, ...(used ? { uses: used } : {}) };
    });
  }
  const foundOn = async (device: string): Promise<Found[]> =>
    (device === link.id ? foundHere() : (await link.call(device, foundRoute, {}, { timeoutMs: ANSWER_MS }).catch(() => null))?.skills ?? []);

  function originalsHere(places: readonly Place[]): (Original | null)[] {
    const machine = machineNow(), found = places.some((place) => place.app !== "folder") ? findSkills(machine) : [];
    return places.map(({ app, path }) => {
      if (app === "folder") return readFolderSkill(machine, path)?.original ?? null;
      const skill = found.find((one) => one.origins.includes(path));
      return skill ? foundSkillText(machine, skill) : null;
    });
  }
  const originalRevisionsHere = (places: readonly Place[]) => originalsHere(places).map((original) => original && revisionOf(original.text));
  async function original({ device, app, path }: Place & { device: string }): Promise<Original | null> {
    if (device === link.id) return originalsHere([{ app, path }])[0]!;
    return link.call(device, originalRoute, { app, path }).catch(() => null);
  }

  link.handle(foundRoute, async () => ({ skills: foundHere() }));
  link.handle(revisionsRoute, async ({ places }) => ({ revisions: originalRevisionsHere(places) }));
  link.handle(originalRoute, async (place) => {
    const found = originalsHere([place])[0]!;
    return found && { text: { skillMd: found.text.skillMd, files: [...found.text.files] }, leftOut: found.leftOut };
  });

  return {
    async importable(where: "here" | "everywhere" = "here"): Promise<ImportableSkill[]> {
      const held = appSkills(), devices = where === "here" ? [link.id] : [link.id, ...others().map((device) => device.id)];
      return (await Promise.all(devices.map(foundOn))).flat().filter((found) => !held.some((one) => importedFromThere(one, found) || sameTextAndName(one, found)))
        .map((skill) => ({ id: idOf(skill), name: skill.name, description: skill.description, app: skill.app as SkillSource, ...(skill.uses ? { uses: skill.uses } : {}) }));
    },

    async bringIn(ids: readonly string[]): Promise<{ skills: AppSkill[]; failed: string[]; filesLeftOut: number }> {
      const skills: AppSkill[] = [], failed: string[] = [], wanted = new Set(ids);
      let filesLeftOut = 0;
      for (const device of [link.id, ...others().map((one) => one.id)]) {
        for (const { name, label, app, path } of (await foundOn(device)).filter((skill) => wanted.delete(idOf(skill)))) {
          const found = await original({ device, app, path });
          const added = found && addAppSkill({ text: found.text, source: label, nameSuffix: originSuffix(app)!, origin: { device, app, path } });
          if (added && "skill" in added) {
            skills.push(added.skill);
            filesLeftOut += found.leftOut;
          } else failed.push(name);
        }
        if (!wanted.size) break;
      }
      return { skills, failed, filesLeftOut };
    },

    async updates(): Promise<Map<string, NonNullable<AppSkillWire["update"]>>> {
      const online = new Set([link.id, ...others().map((device) => device.id)]);
      const imported = appSkills().flatMap(({ id, revision, origin }) => (origin && online.has(origin.device) ? [{ id, revision, origin }] : []));
      const found = await Promise.all([...new Set(imported.map((skill) => skill.origin.device))].map(async (device) => {
        const there = imported.filter((skill) => skill.origin.device === device), places = there.map(({ origin: { app, path } }) => ({ app, path }));
        const revisions = device === link.id ? originalRevisionsHere(places) : (await link.call(device, revisionsRoute, { places }, { timeoutMs: ANSWER_MS }).catch(() => null))?.revisions ?? [];
        return there.flatMap(({ id, revision, origin }, at): [string, NonNullable<AppSkillWire["update"]>][] => {
          const now = revisions[at];
          return now && now !== origin.importedRevision && now !== revision ? [[id, { app: origin.app, changedHere: revision !== origin.importedRevision }]] : [];
        });
      }));
      return new Map(found.flat());
    },

    async update(id: string, evenIfChanged = false): Promise<AppSkill | UpdateRefusal> {
      const skill = appSkill(id);
      if (!skill?.origin) return { error: `"${skill?.name ?? id}" was not imported, so there is nothing to update it from.` };
      const { device, app, path, importedRevision } = skill.origin, text = (await original(skill.origin))?.text;
      if (!text) return { error: `The original of "${skill.name}" can't be read now.` };
      if ([importedRevision, skill.revision].includes(revisionOf(text))) return { error: `"${skill.name}" is up to date.` };
      if (skill.revision !== importedRevision && !evenIfChanged) return { error: `"${skill.name}" was changed in the app since it was imported. Updating replaces those changes.`, changedHere: true };
      return replaceAppSkill(skill.id, namedSkillText(text, skill.name), { origin: { device, app, path } });
    },
  };
}
export type SkillImport = ReturnType<typeof createSkillImport>;
