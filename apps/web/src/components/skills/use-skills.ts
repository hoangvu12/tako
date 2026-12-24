import { useCallback, useEffect, useRef, useState } from "react";

import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { friendlyError } from "@/lib/plain-error";
import type { LocaleKey } from "@/locales";
import { useStore, type api, type Bot } from "@/state/store";
import { SKILLS_FRAME, switchIsOn, withProjectSwitch, withSwitch, type AppSkillList, type AppSkillWire, type SkillOriginApp, type SkillSwitches } from "../../../../../packages/shared/app-skills";
import type { ThreadsUse } from "../../../../../packages/shared/wire";
import { SKILL_WARNINGS } from "../../../../../packages/shared/skill-md";
import { askConfirm } from "../ConfirmDialog";

const LIST_CHANGED: ReadonlySet<string> = new Set([SKILLS_FRAME, "lists.stale"]);

export interface Read<T> {
  value: T | null;
  failed: boolean;
  reload(): Promise<void>;
}

const lastReads = new Map<string, unknown>();
export const forgetSkillReads = () => lastReads.clear();

type StartWith = "last read" | "nothing";
const firstRead = <T>(key: string, startWith: StartWith) => ({ key, value: (startWith === "last read" ? lastReads.get(key) ?? null : null) as T | null, failed: false });

interface ReadOptions {
  deviceId?: string;
  changed?: string;
  slowerPath?: string;
  startWith?: StartWith;
}

export function useSkillsRead<T>(path: string | undefined, { deviceId = THIS_DEVICE, changed = "", slowerPath, startWith = "last read" }: ReadOptions = {}): Read<T> {
  const key = `${deviceId} ${path}`;
  const [read, setRead] = useState(() => firstRead<T>(key, startWith));
  const newest = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const asked = ++newest.current;
    const readFrom = async (from: string) => {
      const value = await apiOf(deviceId)<T>(from).catch(() => null);
      if (asked !== newest.current) return;
      if (value !== null && startWith === "last read") lastReads.set(key, value);
      setRead((before) => {
        const now = before.key === key ? before : firstRead<T>(key, startWith);
        return { key, value: value ?? now.value, failed: value === null };
      });
    };
    await readFrom(path);
    if (slowerPath && asked === newest.current) void readFrom(slowerPath);
  }, [deviceId, path, slowerPath, key, startWith]);
  useEffect(() => {
    void reload();
    const stop = listenLiveFrames({ onFrame: ({ kind }) => { if (LIST_CHANGED.has(kind)) void reload(); }, onMissedFrames: () => void reload() });
    return () => {
      newest.current++;
      stop();
    };
  }, [reload, changed]);
  return { ...(read.key === key ? read : firstRead<T>(key, startWith)), reload };
}

export const useSkillList = (deviceId?: string, wanted = true): Read<AppSkillList> =>
  useSkillsRead<AppSkillList>(wanted ? "/api/app-skills" : undefined, { deviceId, slowerPath: "/api/app-skills?updates=now" });

export function useSkillsOnLine(bot: Bot, words: { on: LocaleKey; none: LocaleKey }): string | undefined {
  const { value, failed } = useSkillsRead<{ skills: Array<{ enabled: boolean }> }>(`/api/bots/${bot.id}/skills`, { changed: JSON.stringify([bot.skillsOn, bot.skillsOff]) });
  if (!value) return failed ? t("botPanel.skills.notLoaded") : undefined;
  const count = value.skills.filter((skill) => skill.enabled).length;
  return count ? t(words.on, { count }) : t(words.none);
}

export const skillAppName = (app: SkillOriginApp): string => t(app === "folder" ? "appSkills.folder" : `onboarding.import.source.${app}` as LocaleKey);

export function skillWarning(warning: string): string {
  const known = (Object.keys(SKILL_WARNINGS) as Array<keyof typeof SKILL_WARNINGS>).find((id) => warning.endsWith(SKILL_WARNINGS[id]));
  return known ? warning.slice(0, -SKILL_WARNINGS[known].length) + t(`appSkills.found.${known}`) : warning;
}

export const switchesLocked = (bot: Bot) => bot.yourAccess === "view" || bot.deviceOffline === true;
export const switchLocked = (bot: Bot, skill: AppSkillWire) => switchesLocked(bot) || (skill.waiting === "read" && !switchIsOn(bot, skill));

interface Listed { id: string; on: boolean; needsButton: boolean }
export interface Place { id: string; on: boolean; button?: "own place" | "came later" }

export function useKeptPlaces(whose: string, now: readonly Listed[]): readonly Place[] {
  const kept = useRef<{ whose: string; places: Place[] }>({ whose, places: [] });
  if (kept.current.whose !== whose) kept.current = { whose, places: [] };
  const { places } = kept.current;
  for (const { id, on, needsButton } of now) {
    const place = places.find((one) => one.id === id);
    if (!place) places.push({ id, on, ...(needsButton ? { button: "own place" } : {}) });
    else if (needsButton) place.button ??= "came later";
  }
  return places;
}

type Done = "updated" | "reviewed";

export interface SkillSaves {
  busy(key: string): boolean;
  done(skill: AppSkillWire): Done | undefined;
  failed: { key: string; text: string } | null;
  update(skill: AppSkillWire): Promise<void>;
  setEveryBot(skill: AppSkillWire, on: boolean): Promise<boolean>;
  setForBot(bot: Bot, skill: AppSkillWire, on: boolean): Promise<boolean>;
  setProjectSkill(bot: Bot, name: string, on: boolean): Promise<boolean>;
  setThreadsUse(bot: Bot, threadsUse: ThreadsUse): Promise<boolean>;
  markRead(skill: AppSkillWire): Promise<boolean>;
  remove(skill: AppSkillWire): Promise<boolean>;
}

export const switchKey = (bot: Bot, ref: string) => `${bot.id} ${ref}`;

export function useSkillSaves(request: typeof api, reload: () => Promise<void>, page: string | undefined): SkillSaves {
  const { state, dispatch } = useStore();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<SkillSaves["failed"]>(null);
  const [done, setDone] = useState<ReadonlyMap<string, Done>>(new Map());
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
  const ofSkill = (skill: AppSkillWire, method: string, body?: object, path = "", how?: Done) => save(skill.id, async () => {
    try {
      await request(`/api/app-skills/${skill.id}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (how) setDone((before) => new Map(before).set(skill.id, how));
    } finally {
      await reload();
    }
  });
  function showSaved(botId: string, after: (now: Bot) => Partial<Bot>) {
    const now = bots.current.find((one) => one.id === botId);
    if (!now) return;
    const { messages: _messages, ...row } = now;
    dispatch({ type: "botPatched", bot: { ...row, ...after(now) } });
  }
  const setSwitch = (bot: Bot, ref: string, on: boolean, after: (now: Bot) => SkillSwitches) => save(switchKey(bot, ref), async () => {
    await request(`/api/bots/${bot.id}/skills/${ref}`, { method: "PATCH", body: JSON.stringify({ enabled: on }) });
    showSaved(bot.id, after);
  });

  return {
    busy: (key) => busy.has(key),
    done: (skill) => done.get(skill.id),
    failed,
    async update(skill) {
      const { app, changedHere } = skill.update!;
      if (changedHere && !(await askConfirm({ title: t("appSkills.replace.title", { name: skill.name }), body: t("appSkills.replace.body", { app: skillAppName(app) }), confirmLabel: t("appSkills.replace.confirm") }))) return;
      await ofSkill(skill, "POST", { evenIfChanged: changedHere }, "/update", "updated");
    },
    setEveryBot: (skill, everyBot) => ofSkill(skill, "PATCH", { everyBot }),
    setForBot: (bot, skill, on) => setSwitch(bot, skill.id, on, (now) => withSwitch(now, skill, on)),
    setProjectSkill: (bot, name, on) => setSwitch(bot, name, on, (now) => withProjectSwitch(now, name, on)),
    setThreadsUse: (bot, threadsUse) => save(switchKey(bot, "threadsUse"), async () => {
      await request(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ threadsUse }) });
      showSaved(bot.id, () => ({ threadsUse }));
    }),
    markRead: (skill) => ofSkill(skill, "PATCH", { read: true }, "", "reviewed"),
    remove: (skill) => ofSkill(skill, "DELETE"),
  };
}
