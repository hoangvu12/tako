import { t } from "@/lib/i18n";
import { addTemplate } from "@/lib/template-add";
import { api, type Action, type Bot } from "@/state/store";
import { holdMemory } from "@/lib/held-memory";
import type { LocaleKey } from "@/locales";
import { takeImportName } from "../../../../packages/shared/import-name";
import { factsTopic, GrokImportError, grokMovePlan, mergeGrokBots, parseGrokExport, type GrokBot, type GrokMovePlan, type MoveFrom } from "../../../../packages/shared/grok-import";
import { MESSENGER_PLATFORMS, type MessengerPlatform } from "../../../../packages/shared/messengers";

export interface GrokLook {
  files: Array<{ name: string; modifiedAt: number; text: string }>;
  bots: string[];
}

export function grokErrorText(cause: unknown): string {
  if (!(cause instanceof GrokImportError)) return cause instanceof Error ? cause.message : String(cause);
  return t(`grokMove.error.${cause.code}` as LocaleKey, { keys: cause.keys.join(", ") });
}

export interface FoundExports {
  bots: GrokBot[];
  refused: Array<{ file: string; error: string }>;
}

export function foundExports(files: GrokLook["files"]): FoundExports {
  const refused: FoundExports["refused"] = [];
  const bots = [...files].sort((a, b) => a.modifiedAt - b.modifiedAt).flatMap((file) => {
    try {
      return parseGrokExport(file.text);
    } catch (cause) {
      refused.push({ file: file.name, error: grokErrorText(cause) });
      return [];
    }
  });
  return { bots: mergeGrokBots(bots), refused };
}

export interface GrokPreview {
  plans: Array<GrokMovePlan & { addedAs: string; channelRef?: string }>;
  moved: string[];
  unreadable: string[];
}

export interface GrokPreviewFacts {
  bots: readonly Pick<Bot, "name" | "installedPackage">[];
  servers: ReadonlySet<string>;
  timeZone: string;
  from?: MoveFrom;
}

export function previewGrokMove(bots: readonly GrokBot[], facts: GrokPreviewFacts, names = new Set(facts.bots.map((bot) => bot.name.trim().toLowerCase())),
  servers = new Set(facts.servers), planned = new Set<string>()): GrokPreview {
  const installed = new Set(facts.bots.flatMap((bot) => bot.installedPackage?.id ?? []));
  const preview: GrokPreview = { plans: [], moved: [], unreadable: [] };
  for (const bot of bots) {
    try {
      const plan = grokMovePlan(bot, { timeZone: facts.timeZone, takenServers: servers, ...(facts.from ? { from: facts.from } : {}) });
      if (installed.has(plan.packageId)) {
        preview.moved.push(plan.name);
        continue;
      }
      if (planned.has(plan.packageId)) continue;
      planned.add(plan.packageId);
      for (const connection of plan.document.package.connections ?? []) servers.add(connection.key);
      preview.plans.push({ ...plan, addedAs: takeImportName(plan.name, names), ...(bot.channelRef ? { channelRef: bot.channelRef } : {}) });
    } catch {
      preview.unreadable.push(bot.name);
    }
  }
  return preview;
}

export interface GrokMovedBot {
  id: string;
  name: string;
  section?: string;
  skills: number;
  skillsOff: string[];
  routines: number;
  notes: number;
  memories: number;
  apps: number;
  facts: string[];
  memoryLost?: true;
  notConnected?: MessengerPlatform[];
}

export type SaveFacts = (facts: readonly string[], from: string) => Promise<{ noRoomFor: readonly string[] }>;

export interface GrokReport {
  bots: GrokMovedBot[];
  moved: string[];
  unreadable: string[];
  failed: string[];
}

async function reconnectChannels(ref: string, botId: string): Promise<MessengerPlatform[]> {
  try {
    const { channels } = await api<{ channels: Array<{ platform: MessengerPlatform; ok: boolean }> }>("/api/setup-import/channels", { method: "POST", body: JSON.stringify({ ref, botId }) });
    return channels.filter((channel) => !channel.ok).map((channel) => channel.platform);
  } catch {
    return [...MESSENGER_PLATFORMS];
  }
}

export async function runGrokMove(preview: GrokPreview, dispatch: (action: Action) => void, onBot?: (plan: GrokPreview["plans"][number]) => void,
  saveFacts?: SaveFacts): Promise<GrokReport> {
  const report: GrokReport = { bots: [], moved: preview.moved, unreadable: preview.unreadable, failed: [] };
  for (const plan of preview.plans) {
    onBot?.(plan);
    try {
      const added = await addTemplate(plan.document, dispatch);
      if (added.alreadyAdded) {
        report.moved.push(plan.name);
        continue;
      }
      const bot = added.first;
      if (!bot) throw new Error("no bot");
      const skillsOff: string[] = [];
      for (const skill of plan.skills) {
        const on = skill.on && await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.folder)}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) }).then(() => true, () => false);
        if (!on) skillsOff.push(skill.name);
      }
      const from = plan.document.package.author.name;
      let memoryLost = false;
      const loseMemory = () => { memoryLost = true; };
      let facts = plan.facts;
      const unsaved = facts.length && saveFacts ? await saveFacts(facts, from).then(({ noRoomFor }) => noRoomFor, () => facts) : facts;
      if (unsaved.length) {
        await api(`/api/bots/${encodeURIComponent(bot.id)}/library/notes`, { method: "POST", body: JSON.stringify({ path: "memory/about-you.md", text: factsTopic(unsaved, { name: from, key: "" }) }) }).catch(() => {
          facts = plan.facts.filter((fact) => !unsaved.includes(fact));
          loseMemory();
        });
      }
      await holdMemory(bot.id, from, plan.distill).catch(loseMemory);
      const notConnected = plan.channelRef ? await reconnectChannels(plan.channelRef, bot.id) : [];
      report.bots.push({ id: bot.id, name: bot.name, ...(bot.section ? { section: bot.section } : {}), skills: plan.skills.length, skillsOff, routines: plan.routines, notes: plan.notes, memories: plan.memories, apps: plan.apps, facts, ...(memoryLost ? { memoryLost: true as const } : {}), ...(notConnected.length ? { notConnected } : {}) });
    } catch {
      report.failed.push(plan.name);
    }
  }
  return report;
}

export async function groupUnder(name: string, bots: GrokReport["bots"], dispatch: (action: Action) => void): Promise<void> {
  if (!bots.length) return;
  try {
    const moved = await api<{ bots?: Bot[] }>("/api/sidebar-sections", { method: "POST", body: JSON.stringify({ name, botIds: bots.map((bot) => bot.id) }) });
    for (const bot of moved.bots ?? []) dispatch({ type: "botPatched", bot });
    for (const section of new Set(bots.flatMap((bot) => (bot.section && bot.section !== name ? [bot.section] : [])))) {
      const left = await api<{ sections: string[] }>(`/api/sidebar-sections?section=${encodeURIComponent(section)}`, { method: "DELETE" });
      dispatch({ type: "sectionDeleted", section, sections: left.sections });
    }
  } catch {}
}
