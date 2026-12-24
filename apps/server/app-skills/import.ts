import { createHash } from "node:crypto";
import { z } from "zod";

import type { AppSkillWire, ImportableSkill } from "../../../packages/shared/app-skills.ts";
import type { SkillSource } from "../../../packages/shared/setup-import.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import { findSkills, foundSkillText, setupPaths, thisMachine, topLevelJsonMember, type SetupMachine } from "../setup-import.ts";
import { revisionOf, type SkillText } from "./files.ts";
import { readFolderSkill } from "./folder-skills.ts";
import { addAppSkill, appSkill, appSkills, namedSkillText, originSchema, originSuffix, replaceAppSkill, skillTextSchema, type AppSkill, type SkillOrigin } from "./list.ts";

const placeSchema = originSchema.pick({ app: true, path: true });
type Place = z.infer<typeof placeSchema>;
const foundSchema = z.object({ device: z.string(), places: z.array(placeSchema).min(1), revision: originSchema.shape.importedRevision, name: z.string(), description: z.string(), label: z.string(), uses: z.number().optional() });
type Found = z.infer<typeof foundSchema>;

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

const idOf = ({ device, places }: Found) => createHash("sha256").update(`${device}\0${places[0]!.path}`).digest("hex").slice(0, 16);

const importedFromThere = (one: AppSkill, found: Found) => one.origins.some((origin) => origin.device === found.device && found.places.some((place) => place.path === origin.path));
const sameTextAndName = (one: AppSkill, found: Found) => one.revision === found.revision && one.name.startsWith(found.name);

const isNews = (skill: AppSkill, origin: SkillOrigin, revision: string | null | undefined) => Boolean(revision) && revision !== origin.importedRevision && revision !== skill.revision;
const asImported = ({ device, path, importedRevision }: SkillOrigin) => `${device}\0${path}\0${importedRevision}`;
const changedHere = (skill: AppSkill) => !skill.origins.some((origin) => origin.importedRevision === skill.revision);

export interface SkillImportDeps {
  link: Pick<DeviceLink, "id" | "devices" | "call" | "handle">;
  machine?(): SetupMachine;
}
type SkillUpdates = Map<string, NonNullable<AppSkillWire["update"]>>;
export type UpdateRefusal = { error: string; changedHere?: true };

export function createSkillImport({ link, machine: machineNow = thisMachine }: SkillImportDeps) {
  const lastRead = new Map<string, string | null | undefined>();
  const online = () => [link.id, ...link.devices().filter((device) => !device.self && device.online).map((device) => device.id)];

  function foundHere(): Found[] {
    const machine = machineNow(), uses = claudeCodeUses(machine);
    return findSkills(machine).map((skill) => {
      const used = skill.source === "claudeCode" ? uses[skill.name]?.usageCount : undefined;
      return { device: link.id, places: skill.origins, revision: revisionOf(foundSkillText(machine, skill).text), name: skill.name, description: skill.description, label: skill.label, ...(used ? { uses: used } : {}) };
    });
  }
  const foundOn = async (device: string): Promise<Found[]> =>
    (device === link.id ? foundHere() : (await link.call(device, foundRoute, {}, { timeoutMs: ANSWER_MS }).catch(() => null))?.skills ?? []);

  function originalsHere(places: readonly Place[]): (Original | null)[] {
    const machine = machineNow(), found = places.some((place) => place.app !== "folder") ? findSkills(machine) : [];
    return places.map(({ app, path }) => {
      if (app === "folder") return readFolderSkill(machine, path)?.original ?? null;
      const skill = found.find((one) => one.origins.some((origin) => origin.path === path));
      return skill ? foundSkillText(machine, skill) : null;
    });
  }
  const originalRevisionsHere = (places: readonly Place[]) => originalsHere(places).map((original) => original && revisionOf(original.text));
  async function original({ device, app, path }: Place & { device: string }): Promise<Original | null> {
    if (device === link.id) return originalsHere([{ app, path }])[0]!;
    return link.call(device, originalRoute, { app, path }).catch(() => null);
  }

  function knownUpdates(): SkillUpdates {
    const devices = online();
    return new Map(appSkills().flatMap((skill) => {
      const origin = skill.origins.find((one) => devices.includes(one.device) && isNews(skill, one, lastRead.get(asImported(one))));
      return origin ? [[skill.id, { app: origin.app, changedHere: changedHere(skill) }]] : [];
    }));
  }

  link.handle(foundRoute, async () => ({ skills: foundHere() }));
  link.handle(revisionsRoute, async ({ places }) => ({ revisions: originalRevisionsHere(places) }));
  link.handle(originalRoute, async (place) => {
    const found = originalsHere([place])[0]!;
    return found && { text: { skillMd: found.text.skillMd, files: [...found.text.files] }, leftOut: found.leftOut };
  });

  return {
    async importable(where: "here" | "everywhere" = "here"): Promise<ImportableSkill[]> {
      const held = appSkills(), devices = where === "here" ? [link.id] : online();
      return (await Promise.all(devices.map(foundOn))).flat().filter((found) => !held.some((one) => importedFromThere(one, found) || sameTextAndName(one, found)))
        .map((skill) => ({ id: idOf(skill), name: skill.name, description: skill.description, app: skill.places[0]!.app as SkillSource, ...(skill.uses ? { uses: skill.uses } : {}) }));
    },

    async bringIn(ids: readonly string[]): Promise<{ skills: AppSkill[]; failed: string[]; filesLeftOut: number }> {
      const skills: AppSkill[] = [], failed: string[] = [], wanted = new Set(ids);
      let filesLeftOut = 0;
      const everywhere = (await Promise.all(online().map(foundOn))).flat();
      for (const skill of everywhere.filter((one) => wanted.delete(idOf(one)))) {
        const { device, places, label, name } = skill, found = await original({ device, ...places[0]! });
        const origins = everywhere.filter((one) => one.name === name && one.revision === skill.revision).flatMap((one) => one.places.map((place) => ({ device: one.device, ...place })));
        const added = found && addAppSkill({ text: found.text, source: label, nameSuffix: originSuffix(places[0]!.app)!, origins });
        if (added && "skill" in added) {
          skills.push(added.skill);
          filesLeftOut += found.leftOut;
        } else failed.push(name);
      }
      return { skills, failed, filesLeftOut };
    },

    knownUpdates,

    async updates(): Promise<SkillUpdates> {
      const origins = appSkills().flatMap((skill) => skill.origins);
      await Promise.all(online().map(async (device) => {
        const there = origins.filter((origin) => origin.device === device);
        if (!there.length) return;
        const places = there.map(({ app, path }) => ({ app, path }));
        const revisions = device === link.id ? originalRevisionsHere(places) : (await link.call(device, revisionsRoute, { places }, { timeoutMs: ANSWER_MS }).catch(() => null))?.revisions;
        if (revisions) there.forEach((origin, at) => lastRead.set(asImported(origin), revisions[at]));
      }));
      return knownUpdates();
    },

    async update(id: string, evenIfChanged = false): Promise<AppSkill | UpdateRefusal> {
      const skill = appSkill(id), devices = online();
      if (!skill?.origins.length) return { error: `"${skill?.name ?? id}" was not imported, so there is nothing to update it from.` };
      const originals = (await Promise.all(skill.origins.filter((origin) => devices.includes(origin.device)).map(async (origin) => ({ origin, text: (await original(origin))?.text }))))
        .flatMap(({ origin, text }) => (text ? [{ origin, text, revision: revisionOf(text) }] : []));
      if (!originals.length) return { error: `The original of "${skill.name}" can't be read now.` };
      const newer = originals.find(({ origin, revision }) => isNews(skill, origin, revision));
      if (!newer) return { error: `"${skill.name}" is up to date.` };
      if (changedHere(skill) && !evenIfChanged) return { error: `"${skill.name}" was changed in the app since it was imported. Updating replaces those changes.`, changedHere: true };
      const origins = originals.filter(({ revision }) => revision === newer.revision).map(({ origin: { device, app, path } }) => ({ device, app, path }));
      return replaceAppSkill(skill.id, namedSkillText(newer.text, skill.name), { origins });
    },
  };
}
export type SkillImport = ReturnType<typeof createSkillImport>;
