import { useCallback, useEffect, useRef, useState } from "react";

import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { friendlyError } from "@/lib/plain-error";
import type { LocaleKey } from "@/locales";
import { useStore, type api, type Bot } from "@/state/store";
import { SKILLS_FRAME, switchSet, withProjectSwitch, withSwitch, type AppSkillWire, type SkillOriginApp, type SkillSwitches } from "../../../../../packages/shared/app-skills";
import { SKILL_WARNINGS } from "../../../../../packages/shared/skill-md";
import { askConfirm } from "../ConfirmDialog";

const LIST_CHANGED: ReadonlySet<string> = new Set([SKILLS_FRAME, "lists.stale"]);

export interface Read<T> {
  value: T | null;
  failed: boolean;
  reload(): Promise<void>;
}

/** What a skills route answers, read again whenever a list of skills changes. Without a path nothing is read. */
export function useSkillsRead<T>(path: string | undefined, deviceId = THIS_DEVICE, changed = ""): Read<T> {
  const key = `${deviceId} ${path}`;
  const [read, setRead] = useState<{ key: string; value: T | null; failed: boolean }>({ key, value: null, failed: false });
  const newest = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const asked = ++newest.current;
    const value = await apiOf(deviceId)<T>(path).catch(() => null);
    if (asked !== newest.current) return;
    setRead((before) => ({ key, value: value ?? (before.key === key ? before.value : null), failed: value === null }));
  }, [deviceId, path, key]);
  useEffect(() => {
    void reload();
    const stop = listenLiveFrames({ onFrame: ({ kind }) => { if (LIST_CHANGED.has(kind)) void reload(); }, onMissedFrames: () => void reload() });
    return () => {
      newest.current++;
      stop();
    };
  }, [reload, changed]);
  return read.key === key ? { ...read, reload } : { value: null, failed: false, reload };
}

/** How many skills a bot has on, its project's own included, as its settings row says it. */
export function useSkillsOnLine(bot: Bot, words: { on: LocaleKey; none: LocaleKey }): string | undefined {
  const { value, failed } = useSkillsRead<{ skills: Array<{ enabled: boolean }> }>(`/api/bots/${bot.id}/skills`, THIS_DEVICE, JSON.stringify([bot.skillsOn, bot.skillsOff]));
  if (!value) return failed ? t("botPanel.skills.notLoaded") : undefined;
  const count = value.skills.filter((skill) => skill.enabled).length;
  return count ? t(words.on, { count }) : t(words.none);
}

export const skillAppName = (app: SkillOriginApp): string => t(app === "folder" ? "appSkills.folder" : `onboarding.import.source.${app}` as LocaleKey);

/** A warning in the person's language, with the file it is about. */
export function skillWarning(warning: string): string {
  const known = (Object.keys(SKILL_WARNINGS) as Array<keyof typeof SKILL_WARNINGS>).find((id) => warning.endsWith(SKILL_WARNINGS[id]));
  return known ? warning.slice(0, -SKILL_WARNINGS[known].length) + t(`appSkills.found.${known}`) : warning;
}

export const switchesLocked = (bot: Bot) => bot.yourAccess === "view" || bot.deviceOffline === true;
/** A skill nobody has read yet can only be switched off. */
export const switchLocked = (bot: Bot, skill: AppSkillWire) => switchesLocked(bot) || (skill.waiting === "read" && !switchSet(bot, skill));

export interface SkillSaves {
  busy(key: string): boolean;
  failed: { key: string; text: string } | null;
  update(skill: AppSkillWire): Promise<void>;
  setEveryBot(skill: AppSkillWire, on: boolean): Promise<boolean>;
  setForBot(bot: Bot, skill: AppSkillWire, on: boolean): Promise<boolean>;
  setProjectSkill(bot: Bot, name: string, on: boolean): Promise<boolean>;
  markRead(skill: AppSkillWire): Promise<boolean>;
  remove(skill: AppSkillWire): Promise<boolean>;
}

export const switchKey = (bot: Bot, ref: string) => `${bot.id} ${ref}`;

/** The changes the page makes, each with its own pending state and error. */
export function useSkillSaves(request: typeof api, reload: () => Promise<void>, page: string | undefined): SkillSaves {
  const { state, dispatch } = useStore();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<SkillSaves["failed"]>(null);
  const bots = useRef(state.bots);
  bots.current = state.bots;
  useEffect(() => setFailed(null), [page]);

  async function save(key: string, work: () => Promise<unknown>): Promise<boolean> {
    setBusy((now) => new Set(now).add(key));
    setFailed(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setFailed({ key, text: friendlyError(cause, t("appSkills.notSaved")) });
      return false;
    } finally {
      setBusy((now) => new Set([...now].filter((one) => one !== key)));
    }
  }
  const ofSkill = (skill: AppSkillWire, method: string, body?: object, path = "") => save(skill.id, async () => {
    await request(`/api/app-skills/${skill.id}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }).finally(reload);
  });
  /** The bot's record follows on its own; until then the switch shows what was just saved. */
  const setSwitch = (bot: Bot, ref: string, on: boolean, after: (now: Bot) => SkillSwitches) => save(switchKey(bot, ref), async () => {
    await request(`/api/bots/${bot.id}/skills/${ref}`, { method: "PATCH", body: JSON.stringify({ enabled: on }) });
    const now = bots.current.find((one) => one.id === bot.id);
    if (!now) return;
    const { messages: _messages, ...row } = now;
    dispatch({ type: "botPatched", bot: { ...row, ...after(now) } });
  });

  return {
    busy: (key) => busy.has(key),
    failed,
    async update(skill) {
      const { app, changedHere } = skill.update!;
      if (changedHere && !(await askConfirm({ title: t("appSkills.replace.title", { name: skill.name }), body: t("appSkills.replace.body", { app: skillAppName(app) }), confirmLabel: t("appSkills.replace.confirm") }))) return;
      await ofSkill(skill, "POST", { evenIfChanged: changedHere }, "/update");
    },
    setEveryBot: (skill, everyBot) => ofSkill(skill, "PATCH", { everyBot }),
    setForBot: (bot, skill, on) => setSwitch(bot, skill.id, on, (now) => withSwitch(now, skill, on)),
    setProjectSkill: (bot, name, on) => setSwitch(bot, name, on, (now) => withProjectSwitch(now, name, on)),
    markRead: (skill) => ofSkill(skill, "PATCH", { read: true }),
    remove: (skill) => ofSkill(skill, "DELETE"),
  };
}
