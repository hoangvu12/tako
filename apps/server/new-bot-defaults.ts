import { z } from "zod";
import { profilePatchSchema, fitsOnOneLine } from "./bot-profile.ts";
import { EFFORT_LEVELS, TAKO_COLOR_NAMES } from "../../packages/shared/wire.ts";
import { isModelVariant } from "./contracts.ts";
import { normalizeCronSchedule } from "../../packages/shared/routine-schedule.ts";
import { parseToolScope, type ToolScope } from "../../packages/shared/tool-scope.ts";
import type { TeamSetupFields } from "../../packages/shared/team-setup.ts";
import { RELEASED_TAKO_LOOK_IDS, takoLookId } from "../../packages/shared/tako-looks.ts";
import type { AppConfig } from "./config.ts";
import { allowsMoreComputers, onlyComputer } from "../../packages/shared/computers.ts";

const isComputerSetting = (value: string) => value === "off" || onlyComputer(value) !== null;
const strings = (max: number, length: number) => z.array(z.string().max(length)).max(max);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const weekdays = z.array(z.number().int().min(0).max(6)).min(1).max(7);
const timestamp = z.number().int().nonnegative().max(8_640_000_000_000_000);

export const botDefaultModelSchema = z.object({
  instanceId: z.string().trim().min(1).max(200),
  model: z.string().trim().min(1).max(500),
  effort: z.enum(EFFORT_LEVELS).optional(),
  variant: z.string().refine(isModelVariant, "invalid model variant").optional(),
}).strict().refine(value => value.effort === undefined || value.variant === undefined,
  "choose either a model variant or an effort level");

// Preferences only: consent flags, live grants, bot IDs and execution state can never be replayed as permission grants.
const strictBotDefaultsProfileSchema = profilePatchSchema.extend({
  name: z.string({ error: "name must be a string" }).max(100, { error: "name must be at most 100 characters" })
    .refine(fitsOnOneLine, "name must fit on one line").optional(),
  section: z.string({ error: "section must be a string" }).trim().max(60, { error: "section must be at most 60 characters" }).optional(),
  color: z.enum(TAKO_COLOR_NAMES).optional(),
  mascotExpression: z.string().max(60).nullable().optional(),
  modelSelection: botDefaultModelSchema.optional(),
  computer: z.string().refine(isComputerSetting, "computer must be off or a computer's id").nullable().optional(),
  cloudBackend: z.enum(["box", "vps"]).transform(() => "vps" as const).optional(),
  autoStartVps: z.boolean().optional(),
  cwd: z.string().max(4096).nullable().optional(),
  approvalMode: z.enum(["ask", "auto", "full", "custom"]).optional(),
  alwaysAllow: strings(200, 500).optional(),
  chiefOfStaff: z.boolean().optional(),
  approvePeerComms: z.boolean().optional(),
  peers: strings(1000, 100).nullable().optional(),
  composio: z.boolean().optional(),
  browser: z.boolean().optional(),
  browserProfile: z.string().max(100).nullable().optional(),
  mcpServers: strings(100, 100).nullable().optional(),
  mcpServersOff: strings(100, 100).nullable().optional(),
  toolScope: z.custom<ToolScope>((value) => value !== undefined && parseToolScope(value).ok, "Invalid tool selection")
    .transform((value) => { const parsed = parseToolScope(value); return parsed.ok ? parsed.scope! : value; }).nullable().optional(),
  parkDirectMessages: z.boolean().optional(),
  /** At creation, so a copy of a bot kept off the helper model is off it from its first moment. */
  helperModel: z.boolean().optional(),
}).strict();

const withoutRetiredTemplateFields = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const { managedSections: _dropped, ...rest } = value as Record<string, unknown>;
  return typeof rest.look === "string" ? { ...rest, look: takoLookId(rest.look) } : rest;
};

export const botDefaultsProfileSchema = z.preprocess(withoutRetiredTemplateFields, strictBotDefaultsProfileSchema);

const scheduleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("once"), at: timestamp }).strict(),
  z.object({ type: z.literal("daily"), time: clock, weekdays }).strict(),
  z.object({
    type: z.literal("interval"), everyMinutes: z.number().int().min(5).max(1440), anchorAt: timestamp,
    weekdays: weekdays.nullable().optional(),
    window: z.object({ start: clock, end: clock }).strict().nullable().optional(),
    endsAt: timestamp.nullable().optional(),
  }).strict(),
  z.object({ type: z.literal("cron"), expression: z.string().max(256), timeZone: z.string().max(128) }).strict(),
]).superRefine((value, ctx) => {
  if (value.type === "cron") {
    try { normalizeCronSchedule(value); }
    catch (error) { ctx.addIssue({ code: "custom", message: String(error) }); }
  }
  if (value.type === "interval" && value.window) {
    const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    if (minutes(value.window.end) - minutes(value.window.start) < value.everyMinutes) {
      ctx.addIssue({ code: "custom", message: "The interval must fit inside its time window" });
    }
  }
});

export const botRoutineTemplateSchema = z.object({
  name: z.string().trim().min(1).max(80), prompt: z.string().trim().min(1).max(20_000),
  schedule: scheduleSchema, enabled: z.boolean().optional(),
  runOn: z.enum(["here", "cloud"]).optional(),
  durationMinutes: z.number().int().min(5).max(240).optional(),
  timeoutMinutes: z.number().min(1).max(1440).nullable().optional(),
  overlap: z.enum(["skip", "queue"]).optional(),
  attachments: z.array(z.object({
    id: z.string().min(1).max(200), kind: z.enum(["file", "image"]),
    name: z.string().min(1).max(255), path: z.string().min(1).max(4096), size: z.number().nonnegative(),
  }).strict()).max(50).optional(),
}).strict();

export const botSkillTemplateSchema = z.object({
  name: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64),
  description: z.string().max(1024),
  warnings: strings(100, 2000).default([]),
  source: z.string().min(1).max(2000),
  text: z.string().refine(value => Buffer.byteLength(value, "utf8") <= 262_144, "Skill exceeds 256 KiB"),
  enabled: z.boolean(),
}).strict();

export const newBotDefaultsSchema = z.object({
  profile: botDefaultsProfileSchema.default({}),
  memory: z.record(z.string().regex(/^(?:MEMORY\.md|memory\/[a-zA-Z0-9_-]+\.md)$/),
    z.string().refine(value => Buffer.byteLength(value, "utf8") <= 262_144, "Memory file exceeds 256 KiB"))
    .refine(value => Object.keys(value).length <= 100, "At most 100 memory files").default({}),
  skills: z.array(botSkillTemplateSchema).max(100).default([]),
  routines: z.array(botRoutineTemplateSchema).max(100).default([]),
}).strict().refine(value => Buffer.byteLength(JSON.stringify(value), "utf8") <= 900_000,
  "Bot defaults must fit within 900 KB");

/** Read from disk or from another Device, where an older version may have saved a place instead of a computer. */
export const storedNewBotDefaultsSchema = z.preprocess((value) => {
  const saved = value as { profile?: { computer?: unknown } } | undefined;
  if (typeof saved?.profile?.computer !== "string" || isComputerSetting(saved.profile.computer)) return value;
  const { computer: _place, ...profile } = saved.profile;
  return { ...saved, profile };
}, newBotDefaultsSchema);

export type NewBotDefaults = z.infer<typeof newBotDefaultsSchema>;

export function storedNewBotDefaults(defaults: NewBotDefaults): NewBotDefaults {
  const { takoBody: _picked, look, ...profile } = defaults.profile;
  const released = look !== undefined && RELEASED_TAKO_LOOK_IDS.includes(look);
  return { ...defaults, profile: released ? { ...profile, look } : profile };
}

const ONE_COMPUTER_FIELDS: readonly string[] = ["modelSelection", "cwd", "browserProfile"];
const profileFields = (profile: NewBotDefaults["profile"] | undefined, oneComputer: boolean) =>
  Object.fromEntries(Object.entries(profile ?? {}).filter(([key]) => ONE_COMPUTER_FIELDS.includes(key) === oneComputer));

export function sharedNewBotDefaults(saved: NewBotDefaults | undefined): NewBotDefaults | null {
  const shared = newBotDefaultsSchema.parse({ ...saved, profile: profileFields(saved?.profile, false) });
  return JSON.stringify(shared) === JSON.stringify(newBotDefaultsSchema.parse({})) ? null : shared;
}

export function withSharedNewBotDefaults(shared: NewBotDefaults | null, here: Pick<AppConfig, "newBotDefaults" | "defaultModelSelection">): NewBotDefaults {
  const own = { ...(here.defaultModelSelection ? { modelSelection: here.defaultModelSelection } : {}), ...profileFields(here.newBotDefaults?.profile, true) };
  return newBotDefaultsSchema.parse({ ...shared, profile: { ...shared?.profile, ...own } });
}

/** Security: a bot gives one it makes no more computers than it may use itself. */
export function botMadeDefaults(saved: NewBotDefaults | undefined, makersComputer?: string): Pick<TeamSetupFields, "computer" | "autoStartVps"> {
  const { autoStartVps, computer: ofNewBots } = saved?.profile ?? {};
  const computer = allowsMoreComputers(makersComputer, ofNewBots) ? makersComputer : ofNewBots;
  return { ...(computer ? { computer } : {}), ...(autoStartVps === undefined ? {} : { autoStartVps }) };
}

/** The first thing wrong, as one sentence: a field's own message, else which field is not valid. */
function settingsError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "These bot settings are not valid.";
  if (issue.code === "unrecognized_keys") return `unsupported bot field: ${issue.keys[0] ?? "unknown"}`;
  const field = issue.path.join(".");
  return field && issue.message.startsWith(String(issue.path[0])) ? issue.message : `${field || "the bot"} is not valid`;
}

export function resolveBotCreationDefaults(saved: NewBotDefaults | undefined, body: Record<string, unknown>) {
  if (body.useDefaults !== undefined && typeof body.useDefaults !== "boolean") {
    throw Object.assign(new Error("useDefaults must be true or false"), { status: 400 });
  }
  const template = newBotDefaultsSchema.parse(body.useDefaults === false ? {} : saved ?? {});
  const checked = botDefaultsProfileSchema.safeParse(body.settings === undefined ? {} : body.settings);
  if (!checked.success) throw Object.assign(new Error(settingsError(checked.error)), { status: 400 });
  const explicit = checked.data;
  const profile = { ...template.profile, ...explicit };
  for (const key of ["name", "title", "description", "soul", "modelSelection", "section", "color", "mascotBody", "look", "takoBody"] as const) {
    if (Object.hasOwn(body, key)) Object.assign(profile, { [key]: key === "section" && body[key] === null ? "" : body[key] });
  }
  const resolved = botDefaultsProfileSchema.safeParse(profile);
  if (!resolved.success) throw Object.assign(new Error(settingsError(resolved.error)), { status: 400 });
  if (!resolved.data.name?.trim()) delete resolved.data.name;
  return { ...template, profile: resolved.data };
}
