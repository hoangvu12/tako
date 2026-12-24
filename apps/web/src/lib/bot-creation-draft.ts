import type { NewBotDefaults, BotDefaultsProfile, BotRoutineTemplate } from "../../../../packages/shared/new-bot-defaults";
import type { api, Bot, ModelSelection } from "@/state/store";
import type { BotUpdatePatch } from "@/state/bot-patch-queue";
import type { Routine, RoutineInput } from "./routines";
import type { ChosenPreset } from "./bot-presets";
import { randomUuid } from "./random-uuid";

export const EMPTY_BOT_DEFAULTS: NewBotDefaults = { profile: {}, memory: {}, skills: [], routines: [] };

const routineTemplate = (routine: Routine): BotRoutineTemplate => ({
  name: routine.name, prompt: routine.prompt, schedule: routine.schedule,
  enabled: routine.enabled, runOn: routine.runOn, durationMinutes: routine.durationMinutes,
  timeoutMinutes: routine.timeoutMinutes, overlap: routine.overlap,
  attachments: routine.attachments,
});

export class BotCreationDraft {
  readonly id = `draft-${randomUuid()}`;
  template: NewBotDefaults;
  consent: Pick<BotUpdatePatch, "acknowledgeLocalAuto"> & { acknowledgePeerScope?: boolean } = {};
  routines: Routine[];
  preset?: ChosenPreset;

  constructor(defaults: NewBotDefaults, readonly changed: () => void) {
    this.template = structuredClone(defaults);
    this.routines = defaults.routines.map(routine => this.routine({ ...routine, botId: this.id }));
  }

  get bot(): Bot {
    const { computer, cwd, peers, toolScope, ...profile } = this.template.profile;
    return {
      id: this.id, threadId: this.id, name: "", title: "", description: "", soul: "",
      color: "green", notifications: true, unread: false, messages: [],
      modelSelection: { instanceId: "", model: "" }, ...profile,
      computer: computer ?? undefined, cwd: cwd ?? undefined, peers: peers ?? undefined,
      toolScope: toolScope ?? undefined,
    };
  }

  patch(value: BotUpdatePatch & Partial<BotDefaultsProfile> & { acknowledgePeerScope?: boolean }) {
    const { acknowledgeLocalAuto, acknowledgePeerScope, applyToAllThreads: _all, keepThreadModels: _keep,
      autoApprove, ...profile } = value;
    if (acknowledgeLocalAuto !== undefined) this.consent.acknowledgeLocalAuto = acknowledgeLocalAuto;
    if (acknowledgePeerScope !== undefined) this.consent.acknowledgePeerScope = acknowledgePeerScope;
    if (autoApprove !== undefined && profile.approvalMode === undefined) profile.approvalMode = autoApprove ? "auto" : "ask";
    this.template.profile = { ...this.template.profile, ...profile };
    this.changed();
  }

  setModel(modelSelection: ModelSelection) { this.patch({ modelSelection }); }

  choosePreset(preset: ChosenPreset | undefined) {
    this.preset = preset;
    this.changed();
  }

  export(): NewBotDefaults { return structuredClone({ ...this.template, routines: this.routines.map(routineTemplate) }); }

  private routine(input: RoutineInput, previous?: Routine): Routine {
    const { resultsThreadId: _results, checks: _checks, access: _access, deliver: _deliver, chain: _chain, probe, timing, schedule, ...fields } = input;
    const normalizedSchedule = schedule.type === "interval" ? {
      ...schedule, weekdays: schedule.weekdays ?? undefined,
      window: schedule.window ?? undefined, endsAt: schedule.endsAt ?? undefined,
    } : schedule.type === "limit_reset" ? { ...schedule, repeat: schedule.repeat ?? "once", at: schedule.at ?? null } : schedule;
    return {
      id: previous?.id ?? `draft-${randomUuid()}`, createdAt: previous?.createdAt ?? Date.now(),
      updatedAt: Date.now(), nextRunAt: null, runOn: "maus", ...previous, ...fields,
      enabled: input.enabled ?? previous?.enabled ?? true, target: "bot", botId: this.id,
      timeoutMinutes: input.timeoutMinutes ?? undefined, catchUpMinutes: input.catchUpMinutes ?? undefined,
      modelSelection: input.modelSelection === undefined ? previous?.modelSelection : input.modelSelection ?? undefined,
      fallback: input.fallback === undefined ? previous?.fallback : input.fallback ?? undefined,
      durationMinutes: input.durationMinutes ?? previous?.durationMinutes ?? 30,
      schedule: normalizedSchedule,
      probe: probe ?? undefined, timing: timing ?? undefined,
    };
  }

  request: typeof api = async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const base = `/api/bots/${this.id}`;
    let result: unknown;
    if (path === base && method === "PATCH") {
      this.patch(body); result = { bot: this.bot };
    } else if (path === `${base}/soul` && method === "GET") {
      result = { soul: this.bot.soul, revision: "draft", bytes: new TextEncoder().encode(this.bot.soul).length, limit: 24000, file: "", drift: false };
    } else if ((path === "/api/routines" && method === "POST") || (path.startsWith("/api/routines/draft-") && method === "PATCH")) {
      if (body.target && body.target !== "bot") throw new Error("A new bot's routine must target that bot");
      if (body.botId !== this.id) throw new Error("Routine belongs to another bot");
      const previous = this.routines.find(routine => path === `/api/routines/${routine.id}`);
      if (method === "PATCH" && !previous) throw new Error("No such draft routine");
      const routine = this.routine(body, previous);
      this.routines = [...this.routines.filter(item => item.id !== routine.id), routine];
      this.changed(); result = { routine };
    } else throw new Error("This operation requires a created bot");
    return result as T;
  };
}
