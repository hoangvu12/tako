import { useCallback, useEffect, useRef, useState } from "react";

import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { useDeviceApi } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import type { Bot } from "@/state/store";
import { SKILLS_FRAME, usesEngineSkills, type SkillListing } from "../../../../../packages/shared/app-skills";
import { SKILL_WARNINGS } from "../../../../../packages/shared/skill-md";

const LIST_CHANGED: ReadonlySet<string> = new Set([SKILLS_FRAME, "lists.stale"]);

export type BotSkill = Pick<SkillListing, "name" | "description" | "enabled" | "warnings" | "waiting" | "personOnly" | "project">;

interface Read<T> {
  value: T | null;
  failed: boolean;
  reload(): Promise<void>;
}

const lastReads = new Map<string, unknown>();
export const forgetSkillReads = () => lastReads.clear();

export function useSkillsRead<T>(path: string, changed = ""): Read<T> {
  const api = useDeviceApi();
  const [read, setRead] = useState({ path, value: (lastReads.get(path) ?? null) as T | null, failed: false });
  const newest = useRef(0);
  const reload = useCallback(async () => {
    const asked = ++newest.current;
    const value = await api<T>(path).catch(() => null);
    if (asked !== newest.current) return;
    if (value !== null) lastReads.set(path, value);
    setRead({ path, value: value ?? (lastReads.get(path) ?? null) as T | null, failed: value === null });
  }, [api, path]);
  useEffect(() => {
    void reload();
    const stop = listenLiveFrames({ onFrame: ({ kind }) => { if (LIST_CHANGED.has(kind)) void reload(); }, onMissedFrames: () => void reload() });
    return () => {
      newest.current++;
      stop();
    };
  }, [reload, changed]);
  const current = read.path === path ? read : { value: (lastReads.get(path) ?? null) as T | null, failed: false };
  return { value: current.value, failed: current.failed, reload };
}

export const useBotSkills = (bot: Bot): Read<{ skills: BotSkill[] }> => useSkillsRead(`/api/bots/${bot.id}/skills`, JSON.stringify([bot.skillsOff, bot.modelSelection.instanceId]));

export function useSkillsLine(bot: Bot, driverKind: string | undefined): string | undefined {
  const { value, failed } = useBotSkills(bot);
  if (!value) return failed ? t("botPanel.skills.notLoaded") : undefined;
  const count = value.skills.filter((skill) => skill.enabled).length;
  if (count) return t("botPanel.skills.on", { count });
  return t(driverKind && usesEngineSkills(bot, driverKind) ? "appSkills.engine.short" : "botPanel.none");
}

export function skillWarning(warning: string): string {
  const known = (Object.keys(SKILL_WARNINGS) as Array<keyof typeof SKILL_WARNINGS>).find((id) => warning.endsWith(SKILL_WARNINGS[id]));
  return known ? warning.slice(0, -SKILL_WARNINGS[known].length) + t(`appSkills.found.${known}`) : warning;
}

export interface SkillSaves {
  busy(name: string): boolean;
  failed: { name: string; text: string } | null;
  patch(name: string, body: { enabled: boolean } | { read: true } | { text: string }): Promise<boolean>;
  remove(name: string): Promise<boolean>;
}

export function useSkillSaves(bot: Bot, reload: () => Promise<void>, page: string | undefined): SkillSaves {
  const api = useDeviceApi();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<SkillSaves["failed"]>(null);
  useEffect(() => setFailed(null), [page]);

  async function save(name: string, method: string, body?: object): Promise<boolean> {
    setBusy((now) => new Set(now).add(name));
    setFailed(null);
    try {
      await api(`/api/bots/${bot.id}/skills/${name}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      return true;
    } catch (cause) {
      setFailed({ name, text: friendlyError(cause, t("appSkills.notSaved")) });
      return false;
    } finally {
      await reload();
      setBusy((now) => new Set([...now].filter((one) => one !== name)));
    }
  }
  return { busy: (name) => busy.has(name), failed, patch: (name, body) => save(name, "PATCH", body), remove: (name) => save(name, "DELETE") };
}
