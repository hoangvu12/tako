import { useContext, useState, type ReactNode } from "react";
import { Check, ShieldCheck, X } from "../icons";
import { api, StoreContext, type Bot, type Message, type OptionCardData } from "@/state/store";
import { shareLearnedSkillsMode } from "@/lib/feature-flags";
import { cn } from "@/lib/cn";
import { t, tFromServer } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { SkillRequestPreview } from "@/components/SkillRequestPreview";
import { composioActionPhrase, outboundSummary } from "@/lib/approval-summary";
import { ReviewRecord, showsReviewRecord } from "./ReviewCards";
import { cadenceWhen, niceDate, niceTime, scheduleLabel } from "@/lib/schedule-label";
import { cronCadence, cronScheduleLabel } from "../../../../packages/shared/cron-label";
import { spellOutHiddenCharacters } from "../../../../packages/shared/hidden-characters";
import { PROFILE_REQUEST_FIELDS, type ProfileRequestField } from "../../../../packages/shared/profile-request";
import { routineSetsScript, type RoutineRequestSchedule } from "../../../../packages/shared/routine-request";
import type { SkillShareRecord } from "../../../../packages/shared/skill-request";
import { cardAutomation } from "@/lib/automations";
import { yourComputerAsk } from "@/lib/your-computer";
import { askFirstLine } from "@/lib/ask-first";
import { TriggerCard } from "./TriggerCard";
import { ASK_CARD_LIFT, ASK_CARD_RING } from "./AskCard";
import { EventRow, LINE_ACTION } from "./EventRow";
import { listOf, type EventLine, type LineIcon } from "@/lib/event-of";
import type { IconName } from "./Icon";
import { CardHint } from "./CardHint";
import { lowerFirst } from "../lib/lower-first";
import { appActionLine } from "@/lib/app-action";
import { RevealedText } from "./RevealedText";
import { ServiceTile } from "./ServiceIcon";
import { appLogo } from "./connect-apps/logos";
import { friendlyError } from "@/lib/plain-error";

interface ToolLabels {
  [tool: string]: LocaleKey;
}

const ROUTINE_SETTLED_LABEL = {
  create: "approval.status.routineScheduled",
  update: "approval.status.routineUpdated",
  pause: "approval.status.routinePaused",
  resume: "approval.status.routineResumed",
  run_now: "approval.status.routineRunQueued",
  delete: "approval.status.routineDeleted",
} as const;

const SKILL_SETTLED_LABEL = {
  create: "approval.status.skillEnabled",
  update: "approval.status.skillUpdated",
} as const;

/** Schedules and webhooks alike are "automations" to a person. */
const AUTOMATION_APPLIED_LINE = {
  create: "approval.applied.automation.create",
  update: "approval.applied.automation.update",
  pause: "approval.applied.automation.pause",
  resume: "approval.applied.automation.resume",
  run_now: "approval.applied.automation.runNow",
  delete: "approval.applied.automation.delete",
} as const;
const WAIT_APPLIED_LINE = {
  waiting: "approval.applied.wait",
  fired: "approval.applied.waitFired",
  expired: "approval.applied.waitExpired",
  cancelled: "approval.applied.waitCancelled",
} as const;

const SKILL_APPLIED_LINE = {
  create: "approval.applied.skill.create",
  update: "approval.applied.skill.update",
} as const;

const PROFILE_FIELD_LABEL: Record<ProfileRequestField, LocaleKey> = {
  name: "approval.applied.field.name",
  title: "approval.applied.field.title",
  description: "approval.applied.field.description",
  soul: "approval.applied.field.soul",
  cwd: "approval.applied.field.cwd",
  notifications: "approval.applied.field.notifications",
  speakReplies: "approval.applied.field.speakReplies",
  color: "approval.applied.field.color",
  look: "approval.applied.field.look",
  takoBody: "approval.applied.field.takoBody",
  mascotExpression: "approval.applied.field.mascotExpression",
  replyStyle: "approval.applied.field.replyStyle",
  voice: "approval.applied.field.voice",
  voiceNotes: "approval.applied.field.voiceNotes",
};

/** A routine card no one answered is from before Triggers v2 applied changes on their own: nothing can confirm it now.
 * A script check is the exception, its card waits on the person. */
const staleRoutineCard = (card: OptionCardData) => Boolean(card.routineRequest && !card.answered && !routineSetsScript(card.routineRequest.operation));

/** The card brings its own question and answer words (its title and first option): team setup and MCP server changes. */
export const titledCard = (card: OptionCardData | undefined) => Boolean(card?.teamSetupRequest || card?.mcpRequest);

export function approvalCardOutcome(card: OptionCardData): string | undefined {
  const isProposal = Boolean(card.routineRequest || card.skillRequest || card.profileRequest || card.modelRequest || titledCard(card));
  if (card.expired === true || staleRoutineCard(card)) return t(isProposal || !card.tool ? "approval.status.expired" : "approval.status.timedOut");
  if (!card.answered) return undefined;
  if (card.undone === true) return t("approval.status.undone");
  if (card.answered !== "allow") return isProposal ? t("approval.status.cancelled") : t("approval.status.denied");
  if (card.teamSetupRequest) return card.teamSetupRequest.deletion ? "Bot deleted" : "Team setup applied";
  const routineAction = card.routineRequest?.operation.action;
  if (routineAction) return t(ROUTINE_SETTLED_LABEL[routineAction]);
  const skillAction = card.skillRequest?.action;
  if (skillAction) return t(SKILL_SETTLED_LABEL[skillAction]);
  if (card.profileRequest) return t("approval.status.profileUpdated");
  if (card.modelRequest) return t("approval.status.modelChanged");
  if (card.routineRequest) return t("approval.status.routineConfirmed");
  if (card.skillRequest) return t("approval.status.skillConfirmed");
  return t("approval.status.allowed");
}

export function toolLabel(tool?: string): string {
  if (!tool) return t("approval.tool.takeAction");
  const bare = tool.replace(/^mcp__[^_]+__/, "").replace(/_/g, " ");
  const nice: ToolLabels = {
    Bash: "approval.tool.runCommand",
    Read: "approval.tool.readFile",
    Write: "approval.tool.writeFile",
    Edit: "approval.tool.editFile",
    WebFetch: "approval.tool.fetchWebPage",
    WebSearch: "approval.tool.searchWeb",
    schedule_routine: "approval.tool.scheduleRoutine",
    manage_routine: "approval.tool.changeRoutine",
    stage_skill: "approval.tool.enableSkill",
    update_skill: "approval.tool.updateSkill",
    update_profile: "approval.tool.updateProfile",
    // ACP drivers may send the protocol's toolCall kind as the tool, so every kind maps to a phrase ("shell" is
    // execute; "tool" is no kind at all).
    shell: "approval.tool.runCommand",
    edit: "approval.tool.editFile",
    read: "approval.tool.readFile",
    fetch: "approval.tool.fetchWebPage",
    delete: "approval.tool.deleteFile",
    think: "approval.tool.think",
    other: "approval.tool.takeAction",
    tool: "approval.tool.useTool",
  };
  const key = nice[tool];
  if (key) return t(key);
  return composioActionPhrase(tool.replace(/^mcp__[^_]+__/, "")) ?? bare;
}

function plainWhen(schedule: RoutineRequestSchedule): string {
  if (schedule.type === "once") {
    return new Date(schedule.at).toDateString() === new Date().toDateString()
      ? t("approval.applied.today", { time: niceTime(schedule.at) })
      : `${niceDate(schedule.at)}, ${niceTime(schedule.at)}`;
  }
  if (schedule.type === "cron") {
    const cadence = cronCadence(schedule.expression);
    if (cadence) return cadenceWhen(cadence);
    const label = cronScheduleLabel(schedule);
    return label.startsWith("Cron ") ? "" : label;
  }
  if (schedule.type === "interval") return scheduleLabel({ ...schedule, anchorAt: schedule.anchorAt ?? 0 });
  if (schedule.type === "limit_reset") return scheduleLabel({ ...schedule, at: null });
  return scheduleLabel(schedule);
}

export function appliedChange(card: OptionCardData, name: string): { line: string; canUndo: boolean; cancels?: boolean; detail?: string } | undefined {
  const routine = card.routineRequest;
  if (routine) {
    const operation = routine.operation;
    const undo = routine.undo;
    const when = undo?.schedule && operation.action !== "pause" && operation.action !== "delete" && operation.action !== "run_now"
      ? plainWhen(undo.schedule)
      : "";
    const title = [
      undo?.name ?? (operation.action === "create" ? operation.routine.name : ""),
      operation.forBot ? t("approval.applied.forBot", { target: `@${operation.forBot.name}` }) : "",
    ].filter(Boolean).join(" · ") + (when ? `, ${when}` : "");
    const canUndo = operation.action === "create" ? Boolean(routine.resultId)
      : operation.action === "update" ? Boolean(undo?.before && undo.appliedUpdatedAt !== undefined)
        : operation.action === "pause" || operation.action === "resume" ? undo?.appliedUpdatedAt !== undefined
          : operation.action === "delete" ? Boolean(undo?.before)
            : false;
    return { line: t(AUTOMATION_APPLIED_LINE[operation.action], { name, title }), canUndo };
  }
  const wait = card.waitRequest;
  if (wait) return { line: t(WAIT_APPLIED_LINE[wait.settled ?? "waiting"], { name, title: wait.label }), canUndo: !wait.settled, cancels: true };
  const webhook = card.webhookRequest;
  if (webhook) {
    const target = webhook.operation.forBot ? ` · ${t("approval.applied.forBot", { target: `@${webhook.operation.forBot.name}` })}` : "";
    return { line: t(AUTOMATION_APPLIED_LINE[webhook.operation.action], { name, title: `${webhook.undo?.name ?? ""}${target}` }), canUndo: webhook.operation.action !== "run_now" };
  }
  const skill = card.skillRequest;
  if (skill) {
    return {
      line: t(SKILL_APPLIED_LINE[skill.action], { name, title: skill.name }),
      canUndo: skill.action === "create" || Boolean(skill.previous),
    };
  }
  const profile = card.profileRequest;
  if (profile) {
    const changed = PROFILE_REQUEST_FIELDS.filter((field) => profile.changes[field] !== undefined)
      .map((field) => t(PROFILE_FIELD_LABEL[field])).join(", ");
    // the line only says it happened; what changed waits behind Details
    return { line: t("approval.applied.profileOwnPlain", { name }), canUndo: Boolean(profile.undo), detail: changed };
  }
  const model = card.modelRequest;
  if (model) {
    const title = model.selection.model;
    const line = model.targetBotId === model.botId
      ? t("approval.applied.modelOwn", { name, title })
      : t("approval.applied.modelOther", { name, target: `@${model.targetName}`, title });
    return { line, canUndo: true };
  }
  const setup = card.teamSetupRequest;
  if (setup?.deletion) return { line: t("approval.applied.botDeleted", { name, target: `@${setup.deletion.name}` }), canUndo: false };
  if (setup?.result) {
    const names = (action: "created" | "updated") => setup.result!.bots.filter((bot) => bot.action === action).map((bot) => `@${bot.name}`).join(", ");
    const title = [names("created") && t("approval.applied.teamAdded", { names: names("created") }),
      names("updated") && t("approval.applied.teamUpdated", { names: names("updated") })].filter(Boolean).join("; ");
    return { line: t("approval.applied.teamSetup", { name, title }), canUndo: Boolean(setup.undo) };
  }
  if (card.teamMemoryRequest) {
    return { line: t("approval.applied.teamMemory", { name, title: card.subtitle.split(" — ")[0] ?? "" }), canUndo: Boolean(card.teamMemoryRequest.revision) };
  }
  return undefined;
}

const ROUTINE_LINE = {
  create: ["chat.line.routineCreated", "chat.event.routineCreated"],
  update: ["chat.line.routineUpdated", "chat.event.routineUpdated"],
  pause: ["chat.line.routinePaused", "chat.event.routinePaused"],
  resume: ["chat.line.routineResumed", "chat.event.routineResumed"],
  run_now: ["chat.line.routineRan", "chat.event.routineRan"],
  delete: ["chat.line.routineDeleted", "chat.event.routineDeleted"],
} as const satisfies Record<string, readonly [LocaleKey, LocaleKey]>;
const WAIT_LINE = {
  waiting: "chat.line.waitingFor",
  fired: "chat.line.finishedWaiting",
  expired: "chat.line.stoppedWaiting",
  cancelled: "chat.line.stoppedWaiting",
} as const satisfies Record<string, LocaleKey>;

const quiet = (icon: LineIcon, words: string, behind?: string, ring = false): EventLine =>
  ({ icon, words, ring, arrow: Boolean(behind) && !ring, tone: "quiet", ...(behind ? { opens: { kind: "text" as const, text: behind } } : {}) });
const glyph = (name: IconName): LineIcon => ({ kind: "glyph", name });
const forBot = (line: EventLine, bot: { name: string } | undefined): EventLine =>
  bot ? { ...line, words: t("chat.line.forBot", { line: line.words, name: bot.name }) } : line;
const routineWords = (action: keyof typeof ROUTINE_LINE, name: string) => name ? t(ROUTINE_LINE[action][0], { name }) : t(ROUTINE_LINE[action][1]);

export function appliedLines(card: OptionCardData): EventLine[] {
  const routine = card.routineRequest;
  if (routine) {
    const operation = routine.operation;
    const name = routine.undo?.name ?? (operation.action === "create" ? operation.routine.name : "");
    const when = routine.undo?.schedule && operation.action !== "pause" && operation.action !== "delete" && operation.action !== "run_now"
      ? plainWhen(routine.undo.schedule) : "";
    return [forBot(quiet(glyph("clock"), routineWords(operation.action, name), when), operation.forBot)];
  }
  const wait = card.waitRequest;
  if (wait) return [quiet(glyph("hourglass"), t(WAIT_LINE[wait.settled ?? "waiting"], { name: wait.label }), undefined, !wait.settled)];
  const webhook = card.webhookRequest;
  if (webhook) return [forBot(quiet(glyph("lightning"), routineWords(webhook.operation.action, webhook.undo?.name ?? "")), webhook.operation.forBot)];
  const skill = card.skillRequest;
  if (skill) {
    const key = skill.learnedBy === "review" ? (skill.action === "create" ? "chat.line.skillLearned" : "chat.line.skillImproved")
      : skill.action === "create" ? "chat.line.skillAdded" : "chat.line.skillUpdated";
    return [quiet(glyph("skills"), t(key, { name: skill.name }))];
  }
  const profile = card.profileRequest;
  if (profile) return [forBot(quiet(glyph("settings-gear"), t("chat.event.settingsUpdated")), profile.targetBotId !== profile.botId ? { name: profile.targetName } : undefined)];
  const model = card.modelRequest;
  if (model) return [forBot(quiet(glyph("chip"), t("chat.line.switchedTo", { name: model.selection.model })), model.targetBotId !== model.botId ? { name: model.targetName } : undefined)];
  const setup = card.teamSetupRequest;
  if (setup?.deletion) return [quiet({ kind: "bot", name: setup.deletion.name }, t("chat.line.botDeleted", { name: setup.deletion.name }))];
  if (setup?.result) {
    const bots = (action: "created" | "updated") => setup.result!.bots.filter((bot) => bot.action === action);
    const named = (key: "chat.line.botCreated" | "chat.line.botUpdated", made: ReturnType<typeof bots>) =>
      made.length ? [quiet({ kind: "bot", botId: made[0]!.id, name: made[0]!.name }, t(key, { name: listOf(made.map((bot) => bot.name)) }))] : [];
    return [
      ...named("chat.line.botCreated", bots("created")),
      ...named("chat.line.botUpdated", bots("updated")),
      ...setup.result.newTeams.map((name) => quiet(glyph("people"), t("chat.line.sectionCreated", { name }))),
    ];
  }
  if (card.teamMemoryRequest) return [quiet(glyph("brain"), t("chat.event.teamMemorySaved"), card.subtitle.split(" — ")[0])];
  return [];
}

function AppliedChangeLine({
  card,
  threadId,
}: {
  card: OptionCardData;
  threadId?: string;
}) {
  const [error, setError] = useState<string>();
  const [sharing, setSharing] = useState(false);
  const [undoing, setUndoing] = useState(false);
  // Kept until the card's own patch arrives, so the Share button cannot come back in between.
  const [sharedNow, setSharedNow] = useState<{ requestId: string; shared: SkillShareRecord }>();
  const store = useContext(StoreContext);
  const config = store?.state.config ?? null;
  const undone = card.undone === true;
  const skill = card.skillRequest;
  const shared = skill?.shared ?? (sharedNow && sharedNow.requestId === card.requestId ? sharedNow.shared : undefined);
  const canShare = Boolean(skill && !shared && !undone && threadId && card.requestId)
    && shareLearnedSkillsMode(config) === "ask";
  const share = () => {
    const requestId = card.requestId;
    if (!threadId || !requestId || sharing) return;
    setSharing(true);
    setError(undefined);
    api<{ shared: SkillShareRecord }>(`/api/threads/${threadId}/share-skill`, { method: "POST", body: JSON.stringify({ requestId }) })
      .then((response) => setSharedNow({ requestId, shared: response.shared }))
      .catch((failure: unknown) => {
        setError(t("approval.applied.shareFailed", { error: friendlyError(failure) }));
      })
      .finally(() => setSharing(false));
  };
  const undoable = skill?.learnedBy === "review" || card.routineRequest?.operation.action === "delete";
  const canUndo = Boolean(undoable && !undone && threadId && card.requestId && appliedChange(card, "")?.canUndo);
  const undo = () => {
    if (!threadId || !card.requestId || undoing) return;
    setUndoing(true);
    setError(undefined);
    api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId: card.requestId }) })
      .catch((failure: unknown) => setError(friendlyError(failure)))
      .finally(() => setUndoing(false));
  };
  const sharedNames = shared?.assigned.filter((bot) => bot.botId !== skill?.botId).map((bot) => bot.name) ?? [];
  const skippedNames = shared?.skipped.map((bot) => bot.name) ?? [];
  const lines = appliedLines(card);
  const last = lines.length - 1;
  const note = "shrink-0 whitespace-nowrap text-ink-tertiary";
  return (
    <div className="flex w-full flex-col items-center gap-1" data-applied-change="">
      {lines.map((line, index) => <EventRow key={index} line={line} botId="" beside={index === last && (
        <>
          {shared && !undone && <span className={note}>· {sharedNames.length ? t("approval.applied.sharedSkill", { names: sharedNames.join(", ") }) : t("approval.applied.sharedSkillNobody")}</span>}
          {undone && !card.waitRequest && <span className={note}>· {t("approval.applied.undone")}</span>}
          {canUndo && <button type="button" onClick={undo} disabled={undoing} className={LINE_ACTION}>{undoing ? t("automations.card.undoing") : t("automations.card.undo")}</button>}
          {canShare && <button type="button" onClick={share} disabled={sharing} className={LINE_ACTION}>{sharing ? t("approval.applied.sharingSkill") : t("approval.applied.shareSkill")}</button>}
        </>
      )} />)}
      {shared && !undone && skippedNames.length > 0 && (
        <div className="text-center text-[12px] leading-4 text-ink-tertiary">{t("approval.applied.shareSkipped", { names: skippedNames.join(", ") })}</div>
      )}
      {!error && !shared && !undone && skill?.shareError && (
        <div className="text-center text-[12px] leading-4 text-warning">{t("approval.applied.shareFailed", { error: skill.shareError })}</div>
      )}
      {error && <div role="alert" className="text-center text-[12px] leading-4 text-warning">{error}</div>}
    </div>
  );
}

/** Whether a settled card left a change grok would show as a transcript event. */
export function showsSettledChange(card: OptionCardData | undefined): card is OptionCardData {
  return Boolean(card && card.answered === "allow" && !card.held && !card.expired && card.requestId && appliedLines(card).length > 0 && appliedChange(card, ""));
}

/** A settled change, in a chat that talks in bubbles: one event line. Only a change that applied on its own can be undone here. */
export function SettledChangeEvent({ message, threadId }: { bot?: Pick<Bot, "name">; message: Message; threadId?: string }) {
  const card = message.card;
  if (!showsSettledChange(card)) return null;
  return <AppliedChangeLine card={card} threadId={threadId} />;
}

/** The app a card's tool belongs to, as its tile: the brand mark we keep, else its site's icon. */
export function AppActionLogo({ card, size = 20 }: { card: Pick<OptionCardData, "appAction">; size?: number }) {
  const action = card.appAction;
  if (!action) return null;
  const logo = appLogo(action.app);
  return (
    <ServiceTile size={size} card={logo
      ? { label: action.app, image: logo.src, padded: logo.padded, background: logo.background, scale: logo.scale }
      : { label: action.app, domain: action.domain ?? null, padded: true }} />
  );
}

export const APPROVAL_CODE_CHIP =
  "inline-flex min-w-0 max-w-full items-baseline rounded-full bg-inset px-2 pb-px pt-[3px] font-mono text-[13px] leading-5 text-ink";

const TEXT_ACTION =
  "inline-flex h-6 items-center rounded-full px-2 hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

/** What an allowed step did, said the way grok's steps read: plain words, the command itself only behind Details. */
const DONE_STEP: Partial<Record<string, LocaleKey>> = {
  Bash: "chat.now.ranCommand", shell: "chat.now.ranCommand",
  Read: "chat.now.readFile", read: "chat.now.readFile",
  Write: "chat.now.wroteFile",
  Edit: "chat.now.editedFile", edit: "chat.now.editedFile",
  WebFetch: "chat.now.readPage", fetch: "chat.now.readPage",
  WebSearch: "chat.now.searchedWeb",
};

export function doneStepLine(tool: string | undefined): string | null {
  const key = tool ? DONE_STEP[tool] : undefined;
  return key ? t(key) : null;
}

const DENIED_STEP: Partial<Record<string, LocaleKey>> = {
  Bash: "chat.line.deniedCommand", shell: "chat.line.deniedCommand", execute: "chat.line.deniedCommand",
  Write: "chat.line.deniedEdit", Edit: "chat.line.deniedEdit", edit: "chat.line.deniedEdit",
  Read: "chat.line.deniedRead", read: "chat.line.deniedRead",
  WebFetch: "chat.line.deniedPage", fetch: "chat.line.deniedPage",
};

function deniedLine(tool: string | undefined): string {
  const key = tool ? DENIED_STEP[tool] : undefined;
  return key ? t(key) : t("chat.line.deniedOther", { what: lowerFirst(toolLabel(tool)) });
}

function firstLineOf(text: string): string {
  const line = text.split("\n", 1)[0] ?? "";
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

function CompactApprovalRow({
  header,
  summary,
  detail,
  showDetailInline,
  outcome,
  byVoice,
  waiting,
  answeredBelow,
}: {
  header: string;
  summary?: string;
  detail: string;
  showDetailInline: boolean;
  outcome?: string;
  byVoice: ReactNode;
  waiting: boolean;
  answeredBelow: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((value) => !value);
  if (waiting && answeredBelow) {
    return (
      <div data-approval-row="pending" className="sr-only">
        {header}{summary ? ` ${summary}` : ""}{detail && showDetailInline && <> <RevealedText text={firstLineOf(detail)} /></>}. {t("approval.status.waitingAnswer")}
      </div>
    );
  }
  if (!waiting) {
    const behind = [summary, detail].filter(Boolean).join("\n");
    return (
      <div data-approval-row="settled" className="contents">
        <span className="sr-only" aria-live="polite">{outcome}</span>
        <EventRow botId="" line={{ icon: { kind: "glyph", name: "shield" }, words: header, ring: false, arrow: Boolean(behind), tone: "quiet" }} beside={byVoice}
          behind={behind ? (
            <pre tabIndex={0} aria-label={t("approval.aria.details")}
              className="max-h-40 w-full max-w-[560px] overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-transparent bg-(--card-code-fill) px-3 py-2 text-start font-mono text-[13px] leading-[18px] text-ink">
              <RevealedText text={behind} />
            </pre>
          ) : undefined} />
      </div>
    );
  }
  return (
    <div
      data-tour="approval"
      data-approval-row="pending"
      className="w-full max-w-[840px] text-[13px] text-ink-secondary"
    >
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 leading-5">
        <ShieldCheck size={14} className="shrink-0 self-center text-accent" aria-hidden="true" />
        <span className="min-w-0 break-words text-ink">{header}</span>
        {summary && <span className="min-w-0 break-words">{summary}</span>}
        {detail && showDetailInline && (
          <span role="group" aria-label={t("approval.aria.details")} className="min-w-0 max-w-full">
            <button
              type="button"
              aria-expanded={open}
              title={spellOutHiddenCharacters(detail)}
              onClick={toggle}
              className={cn(APPROVAL_CODE_CHIP, "text-left hover:bg-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
            >
              <span className="truncate"><RevealedText text={detail} /></span>
            </button>
          </span>
        )}
        <span className="shrink-0" aria-live="polite">· {outcome ?? t("approval.status.waitingAnswer")}</span>
        {byVoice}
        {detail && !showDetailInline && (
          <button
            type="button"
            aria-expanded={open}
            onClick={toggle}
            className={cn(TEXT_ACTION, "text-ink-tertiary hover:text-ink-secondary")}
          >
            {open ? t("approval.applied.hideDetails") : t("approval.applied.details")}
          </button>
        )}
      </div>
      {open && (
        <pre
          tabIndex={0}
          aria-label={t("approval.aria.details")}
          className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-inset px-4 py-3 font-mono text-[12px] leading-relaxed text-ink"
        >
          <RevealedText text={detail} />
        </pre>
      )}
    </div>
  );
}

export function ApprovalCard({
  bot,
  message,
  threadId,
}: {
  bot?: Pick<Bot, "name">;
  message: Message;
  threadId?: string;
}) {
  const card = message.card;
  if (!card) return null;
  if (showsReviewRecord(card)) return <ReviewRecord card={card} />;
  if (cardAutomation(card)) return <TriggerCard card={card} threadId={threadId} />;
  const applied = card.autoApplied === true && card.answered === "allow" && !card.held
    ? appliedChange(card, bot?.name ?? t("approval.someone"))
    : undefined;
  if (applied) return <AppliedChangeLine card={card} threadId={threadId} />;
  const settled = card.answered;
  const expired = card.expired === true || staleRoutineCard(card);
  const via = card.answeredBy?.via;
  const byVoice = via ? <span className="text-ink-tertiary">· {t(via === "call" ? "approval.status.byVoice" : "approval.status.byReaction")}</span> : null;
  const isRoutineRequest = Boolean(card.routineRequest);
  const isSkillRequest = Boolean(card.skillRequest);
  const isProfileRequest = Boolean(card.profileRequest);
  const titled = titledCard(card);
  const routineAction = card.routineRequest?.operation.action;
  const skillAction = card.skillRequest?.action;
  const heldNote = tFromServer(card.heldCode, card.held);
  const outcome = approvalCardOutcome(card);
  const outbound = outboundSummary(card);
  const displayTool = isRoutineRequest
    ? routineAction === "create" ? "schedule_routine" : "manage_routine"
    : isSkillRequest
      ? skillAction === "update" ? "update_skill" : "stage_skill"
    : isProfileRequest
      ? "update_profile"
    : card.tool;
  const profileHeader = isProfileRequest && card.profileRequest
    ? card.profileRequest.targetBotId === card.profileRequest.botId
      ? t("approval.card.profileWantsToOwn", { name: bot?.name ?? t("approval.someone") })
      : t("approval.card.profileWantsToOther", {
          name: bot?.name ?? t("approval.someone"),
          target: card.profileRequest.targetName,
        })
    : undefined;

  if (!isRoutineRequest && !isSkillRequest && !isProfileRequest && !titled && !card.modelRequest) {
    const waiting = !settled && !expired;
    const ask = yourComputerAsk(card, bot?.name ?? t("approval.someone"));
    const allowed = settled === "allow" && !expired;
    const done = !waiting && allowed && !ask && !outbound ? doneStepLine(displayTool) : null;
    const appLine = !ask && !outbound ? appActionLine(card) : undefined;
    const settledWords = waiting ? null : expired ? t("chat.line.didntRun") : allowed ? null : deniedLine(displayTool);
    const header = settledWords ?? done ?? appLine ?? askFirstLine(card, bot?.name ?? t("approval.someone")) ?? (ask ? ask.line : outbound
      ? waiting ? outbound.headline : outbound.headline.replace(/\s*[?？]$/, "")
      : bot
        ? t("approval.card.namedWantsTo", { name: bot.name, action: lowerFirst(toolLabel(displayTool)) })
        : t("approval.card.wantsTo", { action: lowerFirst(toolLabel(displayTool)) }));
    const row = (
      <CompactApprovalRow
        header={header}
        summary={outbound?.summary || undefined}
        detail={ask?.detail ?? card.subtitle}
        showDetailInline={waiting && !outbound && !appLine}
        outcome={outcome}
        byVoice={byVoice}
        waiting={waiting}
        answeredBelow={Boolean(card.requestId && card.tool && !card.dismissed)}
      />
    );
    return waiting && card.requestId && card.tool ? <div className="flex w-full flex-col gap-1">{row}<CardHint id="spot.approval" /></div> : row;
  }

  return (
    <div
      data-tour={settled || expired ? undefined : "approval"}
      className={cn("w-full max-w-[560px] rounded-[24px] px-4 pb-4 pt-3.5", ASK_CARD_RING, ASK_CARD_LIFT, (settled || expired) && "opacity-70")}
    >
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-[15px] font-semibold text-ink">
          {titled ? card.title : outbound ? outbound.headline : profileHeader ?? (
            <>
              {bot
                ? t("approval.card.namedWantsTo", { name: bot.name, action: lowerFirst(toolLabel(displayTool)) })
                : t("approval.card.wantsTo", { action: lowerFirst(toolLabel(displayTool)) })}
            </>
          )}
        </div>
        {displayTool && !titled && !outbound && <span className="shrink-0 font-mono text-[11px] text-ink-secondary">{displayTool}</span>}
      </div>
      {outbound?.summary && <div className="mt-0.5 text-[13px] text-ink-secondary">{outbound.summary}</div>}

      <pre
        tabIndex={0}
        aria-label={
          isRoutineRequest
            ? t("approval.aria.routineDetails")
            : isSkillRequest
              ? t("approval.aria.skillDetails")
              : isProfileRequest
                ? t("approval.aria.profileChange")
                : t("approval.aria.details")
        }
        className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-transparent bg-(--card-code-fill) px-3 py-2 font-mono text-[13px] leading-[18px] text-ink"
      >
        <RevealedText text={card.subtitle} />
      </pre>

      {card.skillRequest && <SkillRequestPreview request={card.skillRequest} />}

      {heldNote && (
        <div className="mt-2 text-[13px] text-warning">
          {heldNote}
        </div>
      )}

      <div className="mt-3 flex items-center gap-1.5 text-[13px] text-ink-secondary">
        {outcome ? (
          <>
            {settled === "allow" && !expired ? <Check size={14} className="text-success" /> : <X size={14} />} {outcome}
            {byVoice}
          </>
        ) : (
          <>
            <ShieldCheck size={14} className="text-accent" />
            {isRoutineRequest || isSkillRequest || isProfileRequest || titled
              ? t("approval.status.waitingConfirmation")
              : t("approval.status.waitingAnswer")}
          </>
        )}
      </div>
    </div>
  );
}
