import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { ADVANCED_FEATURE_KEYS } from "../../../packages/shared/advanced-features.ts";
import { SYNCED_UI_PREFS } from "../../../packages/shared/synced-prefs.ts";
import { writeFileAtomicIfChanged } from "../atomic.ts";
import type { AppConfig } from "../config.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { digest, mergeEntries, seenOf, type Entries, type SharedDoc } from "./docs.ts";
import { forgetKept, keep, keptSchema, mergeKept, seenKept, type Kept, type KeptIn } from "./kept-values.ts";
import { HOME_AWAY, SIDEBAR_PREFS, type SidebarOnHome } from "./sidebar-on-home.ts";
import { HomeOffline } from "./vault.ts";

export const SHARED_SETTINGS_FILE = "shared-settings.json";
const FILE_BEFORE_SHARING = "settings-sync.json";
const TRY_AGAIN_MS = 60_000;

const PICTURE = "profile.avatarUrl";
const FEATURES = ["skillAuthoring", "showToolCalls", "advancedMode", ...ADVANCED_FEATURE_KEYS, "browser", "llmThreadTitles", "quickUpdates", "compactIdleChats", "smartSetupChoices",
  "acpPlanLines", "threadSteps", "agentsToolBridge", "oneControlTool", "routineWakeAgain"] as const;
export const SHARED_SETTINGS = [
  "mainBotId",
  "language", "talkingStyle", "voiceInput", "newBots", "mcp", "context", "loopGuard", "permissions.mode", "permissions.checkingModel", "permissions.rules",
  "profile.name", "profile.email", "profile.aboutMe", PICTURE,
  ...FEATURES.map((name) => `features.${name}`),
  "onboarding.hintsSeen", "onboarding.reelSeen",
  "anthropic.everyClaudeBot", "tts.provider", "tts.voice", "tts.model", "tts.fishModel", "voice.callPreset", "voice.callService", "voice.dictationHears", "voice.language", "voice.readTypedReplies", "voice.idleMinutes", "voice.models", "voice.pause", "voice.words",
  "voice.elevenLabsUses", "voice.elevenLabsTako", "voice.elevenLabsOwn",
] as const;
const NEVER_OFFERED_BACK = new Set(["onboarding.hintsSeen", "onboarding.reelSeen", "ui.tako.sidebarCollapsedSections.v1", "permissions.mode"]);
const VOICE_PRESET = /^voice\.preset\.([\w-]{1,120})$/u;
const APP_ACCOUNT = /^app\.([a-z0-9_-]{1,80})\.account$/u;

const settingSchema = z.object({ value: z.json(), at: z.number(), from: z.string() });
type Setting = z.infer<typeof settingSchema>;
const chosenSchema = z.object({ key: z.string(), value: z.json() });
const sharedSchema = z.object({ settings: z.record(z.string(), settingSchema), kept: z.array(keptSchema(chosenSchema)) });
type Shared = z.infer<typeof sharedSchema>;
const stateSchema = sharedSchema.extend({ version: z.literal(1), here: z.record(z.string(), z.string()) });
type State = z.infer<typeof stateSchema>;
const beforeSharing = z.object({
  seen: z.record(z.string(), z.object({ at: z.number() })).default({}),
  ui: z.record(z.string(), z.string()).default({}),
});

export type Applied = { ok: true } | { ok: false; status: number; error: string };

export const valueAt = (root: unknown, path: string): unknown => path.split(".").reduce<unknown>((node, part) =>
  node && typeof node === "object" && !Array.isArray(node) ? (node as Record<string, unknown>)[part] : undefined, root);
export const settingDigest = (key: string, value: unknown) => createHash("sha256").update(`tako-setting:${key}:${JSON.stringify(value ?? null)}`).digest("hex");
const CLEARED = "";
const CLEARED_BY_NULL = new Set(["voice.callPreset", "voice.callService", "voice.dictationHears", "voice.elevenLabsUses", "voice.elevenLabsTako", "voice.elevenLabsOwn"]);
export const patchFor = (key: string, value: unknown) => key.split(".").reduceRight<unknown>((inner, part) => ({ [part]: inner }), value ?? (CLEARED_BY_NULL.has(key) ? null : CLEARED)) as Record<string, unknown>;

const isSet = (value: unknown) => value !== undefined && value !== null && value !== "";
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const entries = (shared: Shared): Entries<Setting> => Object.entries(shared.settings);
const versions = {
  version: ({ value, at }: Setting) => JSON.stringify([value, at]),
  at: ({ value, at }: Setting) => at + (isSet(value) ? 0.5 : 0),
};

export interface SharedSettingsDeps {
  dataDir: string;
  self(): { name: string };
  config(): AppConfig;
  configFile(): "read" | "missing" | "unreadable";
  saveConfig(patch: Record<string, unknown>): Promise<Applied>;
  appAccounts: { defaults(): Record<string, string>; set(slug: string, accountId: string | null): Promise<unknown> };
  fetchPicture(url: string): Promise<boolean>;
  heldOnHome(): readonly string[];
  changed(): void;
  prefsChanged(): void;
  now?(): number;
}

export function createSharedSettings(deps: SharedSettingsDeps) {
  const file = join(deps.dataDir, SHARED_SETTINGS_FILE);
  const oldFile = join(deps.dataDir, FILE_BEFORE_SHARING);
  const now = deps.now ?? Date.now;
  const heldElsewhere = (key: string) => deps.heldOnHome().some((name) => key === `ui.${name}`);
  const heldAtHome = (key: string) => SIDEBAR_PREFS.some((name) => key === `ui.${name}`);

  function firstState(): State {
    const known = existsSync(oldFile) ? beforeSharing.parse(JSON.parse(readFileSync(oldFile, "utf8"))) : beforeSharing.parse({});
    const from = deps.self().name;
    const settings = Object.fromEntries(Object.entries(known.ui).map(([name, value]): [string, Setting] => [`ui.${name}`, { value, at: known.seen[`ui.${name}`]?.at ?? 0, from }]));
    if (deps.configFile() !== "unreadable") {
      for (const [key, value] of valuesHere([])) settings[key] = { value: (value ?? null) as Setting["value"], at: known.seen[key]?.at ?? 0, from };
    }
    return { version: 1, settings, kept: [], here: Object.fromEntries(Object.entries(settings).map(([key, { value }]) => [key, settingDigest(key, value)])) };
  }
  const load = (): State => (existsSync(file) ? stateSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : firstState());
  const save = (state: State) => writeFileAtomicIfChanged(file, JSON.stringify(state), { mode: 0o600 });

  function valuesHere(sharedKeys: readonly string[]): Map<string, unknown> {
    const cfg = deps.config(), defaults = deps.appAccounts.defaults();
    const slugs = new Set([...Object.keys(defaults), ...sharedKeys.flatMap((key) => APP_ACCOUNT.exec(key)?.[1] ?? [])]);
    const presets = cfg.voice?.presets ?? [];
    const presetIds = new Set([...presets.map(({ id }) => id), ...sharedKeys.flatMap((key) => VOICE_PRESET.exec(key)?.[1] ?? [])]);
    return new Map([
      ...[...presetIds].map((id): [string, unknown] => [`voice.preset.${id}`, presets.find((one) => one.id === id)]),
      ...SHARED_SETTINGS.map((key): [string, unknown] => [key, valueAt(cfg, key)]),
      ...[...slugs].map((slug): [string, unknown] => [`app.${slug}.account`, defaults[slug]]),
    ]);
  }

  function takeOverLocalChanges(): State {
    const configFile = deps.configFile();
    if (configFile === "unreadable") throw new Error("config.json can't be read.");
    const state = load();
    for (const key of Object.keys(state.settings)) if (heldElsewhere(key)) delete state.settings[key];
    for (const [key, value] of valuesHere(Object.keys(state.settings))) {
      const here = settingDigest(key, value), shared = state.settings[key];
      const isNews = key in state.here ? here !== state.here[key] : isSet(value);
      const changedHere = isNews && configFile === "read" && !same(value, shared?.value);
      if (!shared || changedHere) state.settings[key] = { value: (value ?? null) as Setting["value"], at: shared ? now() : 0, from: deps.self().name };
      state.here[key] = here;
    }
    save(state);
    return state;
  }

  async function put(key: string, value: Setting["value"]): Promise<boolean> {
    const slug = APP_ACCOUNT.exec(key)?.[1];
    if (slug) return deps.appAccounts.set(slug, typeof value === "string" ? value : null).then(() => true, () => false);
    const presetId = VOICE_PRESET.exec(key)?.[1];
    if (presetId) return (await deps.saveConfig({ voice: { presets: withPreset(presetId, value) } })).ok;
    if (key === PICTURE && typeof value === "string" && !await deps.fetchPicture(value)) return false;
    return (await deps.saveConfig(key === "tts.provider" ? withItsVoice(value) : patchFor(key, value))).ok;
  }

  function withPreset(id: string, preset: Setting["value"]): unknown[] {
    const presets = deps.config().voice?.presets ?? [];
    if (preset === null) return presets.filter((one) => one.id !== id);
    return presets.some((one) => one.id === id) ? presets.map((one): unknown => one.id === id ? preset : one) : [...presets, preset];
  }

  function withItsVoice(provider: Setting["value"]): Record<string, unknown> {
    const { settings } = load(), text = (key: string) => settings[key]?.value ?? CLEARED;
    return { tts: { ...(provider === null ? {} : { provider }), voice: text("tts.voice"), model: text("tts.model") } };
  }

  let applying: Promise<void> | null = null, again = false, retry: NodeJS.Timeout | undefined;
  async function applyAll(): Promise<void> {
    let waiting = false;
    for (const key of valuesHere(Object.keys(load().settings)).keys()) {
      const wanted = load().settings[key]?.value ?? null;
      if (same(valuesHere([key]).get(key), wanted)) continue;
      const taken = await put(key, wanted);
      const state = load();
      state.here[key] = settingDigest(key, valuesHere([key]).get(key));
      save(state);
      if (!taken) {
        waiting = true;
        console.warn(`settings: ${key} does not fit this device yet`);
      }
    }
    clearTimeout(retry);
    if (waiting) retry = setTimeout(apply, TRY_AGAIN_MS).unref();
  }
  function apply(): void {
    if (applying) { again = true; return; }
    again = false;
    applying = applyAll()
      .catch((error: unknown) => console.warn(`settings: could not use the shared ones: ${(error as Error).message}`))
      .finally(() => {
        applying = null;
        if (again) apply();
      });
  }

  const shared = ({ settings, kept }: State): Shared => ({ settings: Object.fromEntries(Object.entries(settings).filter(([key]) => !heldAtHome(key))), kept });

  const doc: SharedDoc = {
    name: "settings",
    stamp: () => digest(JSON.stringify(shared(takeOverLocalChanges()))),
    read: () => shared(takeOverLocalChanges()),
    write(value) {
      const next = sharedSchema.parse(value), state = takeOverLocalChanges();
      const prefs = (settings: State["settings"]) => Object.entries(settings).filter(([key]) => key.startsWith("ui.") && !heldAtHome(key));
      const prefsChanged = !same(prefs(state.settings), prefs(next.settings));
      const own = Object.fromEntries(Object.entries(state.settings).filter(([key]) => heldAtHome(key)));
      save({ ...state, settings: { ...next.settings, ...own }, kept: next.kept });
      if (prefsChanged) deps.prefsChanged();
      deps.changed();
      apply();
    },
    merge(home, theirs, seen) {
      const ours = sharedSchema.parse(home), mine = sharedSchema.parse(theirs), lost: Kept<z.infer<typeof chosenSchema>>[] = [];
      const merged = mergeEntries(entries(ours), entries(mine), seen, {
        ...versions,
        lost(key, { value, at, from }, winner) {
          if (isSet(value) && !same(value, winner.value) && !NEVER_OFFERED_BACK.has(key)) lost.push(keep(key, { key, value }, from, at));
        },
      });
      return { settings: Object.fromEntries(merged), kept: mergeKept(ours.kept, mine.kept, seen, lost) };
    },
    seen(value) {
      const file = sharedSchema.parse(value);
      return { ...seenOf(entries(file), versions), ...seenKept(file.kept) };
    },
  };

  const kept: KeptIn = {
    list() {
      const { settings, kept } = load();
      return kept.filter(({ value: { key, value } }) => !same(settings[key]?.value, value))
        .map(({ id, value: { key, value }, from, at }) => ({ id, of: "setting", name: key, entry: key, from, at, value }));
    },
    use(id) {
      const state = takeOverLocalChanges(), { key, value } = state.kept.find((one) => one.id === id)!.value;
      state.settings[key] = { value, at: now(), from: deps.self().name };
      save({ ...state, kept: forgetKept(state.kept, id) });
      if (key.startsWith("ui.")) deps.prefsChanged();
      deps.changed();
      apply();
    },
    remove(id) {
      const state = load();
      save({ ...state, kept: forgetKept(state.kept, id) });
      deps.changed();
    },
  };

  function touch(): void {
    const before = existsSync(file) ? readFileSync(file, "utf8") : "";
    takeOverLocalChanges();
    if (readFileSync(file, "utf8") !== before) deps.changed();
  }

  return {
    doc,
    kept,
    touch,

    start(): void {
      try {
        touch();
      } catch (error) {
        console.warn(`settings: this device's own could not be read: ${(error as Error).message}`);
      }
      apply();
    },

    ui(): Record<string, { value: string | null; at: number }> {
      const { settings } = load();
      return Object.fromEntries(SYNCED_UI_PREFS.filter((name) => !heldElsewhere(`ui.${name}`))
        .map((name) => [name, { value: (settings[`ui.${name}`]?.value ?? null) as string | null, at: settings[`ui.${name}`]?.at ?? 0 }]));
    },

    setUi(name: string, value: string | null, changedAt: number): { ok: boolean; at: number } {
      const state = load(), keptAt = state.settings[`ui.${name}`]?.at ?? 0;
      if (changedAt < keptAt) return { ok: false, at: keptAt };
      const at = Math.min(changedAt, now() + 60_000);
      state.settings[`ui.${name}`] = { value, at, from: deps.self().name };
      save(state);
      deps.changed();
      return { ok: true, at };
    },
  };
}

export type SharedSettings = ReturnType<typeof createSharedSettings>;

const awayFromHome = <T>(answer: () => T) => (error: unknown): T => {
  if (error instanceof HomeOffline) return answer();
  throw error;
};

export function createScreenPrefRoutes(deps: {
  settings: Pick<SharedSettings, "ui" | "setUi">;
  owners(auth: RequestAuth): boolean;
  changed(): void;
  onHome: Pick<SidebarOnHome, "heldOnHome" | "order" | "placeOrder">;
}): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/settings-sync/ui") return PASS;
    res.setHeader("cache-control", "no-store");
    const loopback = auth.kind === "loopback" && auth.scopes.includes("admin");
    if (!loopback && !deps.owners(auth)) { req.resume(); return json(res, 403, { error: "Only your own app can read your settings here." }); }
    if (method === "GET") return json(res, 200, { prefs: { ...deps.settings.ui(), ...(deps.onHome.heldOnHome().length ? await deps.onHome.order().catch(awayFromHome(() => ({}))) : {}) } });
    if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
    const sent = z.object({ name: z.enum(SYNCED_UI_PREFS), value: z.string().max(16_384).nullable(), at: z.number().nonnegative() }).safeParse(await readBody(req, 68 * 1024));
    if (!sent.success) return json(res, 400, { error: "send {name, value, at}" });
    const { name, value, at } = sent.data;
    let done: { ok: boolean; at: number };
    if (deps.onHome.heldOnHome().includes(name)) {
      try {
        done = await deps.onHome.placeOrder(name, value, at);
      } catch (error) {
        return awayFromHome(() => json(res, 503, { error: HOME_AWAY }))(error);
      }
    } else done = deps.settings.setUi(name, value, at);
    if (done.ok) deps.changed();
    return json(res, 200, done);
  };
}
