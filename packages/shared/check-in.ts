/** The check-in: the main bot looks at what is new a few times a day and writes first when something matters. Also the
 * job offer it may post (the Skip / Start card) and which bot is the main one. */

export const LOOKS_PER_DAY = [3, 1] as const;
export type LooksPerDay = (typeof LOOKS_PER_DAY)[number];
/** Local hours a look is due at, in the person's time zone. */
export const LOOK_HOURS: Readonly<Record<LooksPerDay, readonly number[]>> = { 3: [8, 13, 17], 1: [8] };
export const MAX_CHECK_IN_MESSAGES_A_DAY = 2;
/** Written to for this long without one answer, it pauses itself. */
export const CHECK_IN_PAUSE_AFTER_MS = 14 * 24 * 60 * 60_000;
export const CHECK_IN_COST_WINDOW_MS = 7 * 24 * 60 * 60_000;
export const MAX_KEPT_LOOKS = 60;

/** `config.checkIn` on the page, and the answer to `PATCH /api/check-in`. */
export interface CheckInStatus {
  enabled: boolean;
  looksPerDay: LooksPerDay;
  /** When it paused itself (epoch ms). Only while `enabled` is false; switching it on or off removes it. */
  pausedAt?: number;
}
export const CHECK_IN_OFF: CheckInStatus = { enabled: false, looksPerDay: 3 };

/** The body of `PATCH /api/check-in`: at least one field. */
export interface CheckInChange {
  enabled?: boolean;
  looksPerDay?: LooksPerDay;
}

/** What plain code found new since the last look. `at` is when it happened. */
export type CheckInWake =
  | { kind: "chat"; botId: string; name: string; at: number }
  | { kind: "app"; app: string; name: string; from?: string; at: number }
  | { kind: "promise"; text: string; due: string };

export type CheckInRead =
  | { kind: "app"; app: string; name: string }
  | { kind: "chat"; botId: string; name: string }
  | { kind: "promises" }
  | { kind: "memory" };

/** `told`: `about` finishes "Told you: ". `skipped`: no AI turn ran; `limit` means today's messages are used up and
 * `unanswered` that the first one waits for an answer. What is new then still counts for the next look. */
export type CheckInOutcome =
  | { kind: "told"; about: string; threadId: string; messageId: string }
  | { kind: "quiet" }
  | { kind: "skipped"; why: "nothing-new" | "limit" | "unanswered" }
  | { kind: "failed"; error: string }
  | { kind: "paused" };

/** One line under Recent looks, written when the look ends. */
export interface CheckInLook {
  id: string;
  at: number;
  /** The main bot at that time. */
  botId: string;
  wokeBy: CheckInWake[];
  read: CheckInRead[];
  outcome: CheckInOutcome;
  /** 0 when no AI turn ran; an estimate from its tokens when the engine gave no price; null when neither is known. */
  costUsd: number | null;
  /** Calls refused because a look only reads, by the app's and the action's names. */
  refused: Array<{ app: string; action: string }>;
}

export type ProactiveRule = "tell" | "never" | "quiet";
/** Local times of day, "21:30". */
export interface QuietHours {
  from: string;
  to: string;
}
/** What the person said about messages they did not ask for, in their own words. */
export interface ProactivePrefs {
  tell: string[];
  never: string[];
  /** null: they set none, so NIGHT counts. */
  quiet: QuietHours | null;
}
export const NIGHT: QuietHours = { from: "23:00", to: "07:00" };
export const PROACTIVE_LINE_CHARS = 200;

/** The body of `POST /api/check-in/tell-me`. For quiet, `text` is two times, "21:30 to 08:00". */
export interface TellMeLine {
  rule: ProactiveRule;
  text: string;
}
/** The body of `DELETE /api/check-in/tell-me`. */
export type TellMeRemoval = { rule: "tell" | "never"; text: string } | { rule: "quiet" };

/** `GET /api/check-in`. */
export interface CheckInView {
  status: CheckInStatus;
  tellMe: ProactivePrefs;
  /** Newest first, at most MAX_KEPT_LOOKS. */
  looks: CheckInLook[];
  /** The known costs of the last 7 days, added up. */
  weekUsd: number;
}

export function weekCost(looks: readonly Pick<CheckInLook, "at" | "costUsd">[], now: number): number {
  return looks.reduce((sum, look) => (look.at > now - CHECK_IN_COST_WINDOW_MS ? sum + (look.costUsd ?? 0) : sum), 0);
}

export const JOB_OFFER_ICONS = [
  "email", "calendar", "reminder", "message", "shopping", "delivery", "travel", "finance", "document", "research", "home", "health",
] as const;
export type JobOfferIcon = (typeof JOB_OFFER_ICONS)[number];
export const MAX_JOB_OFFERS = 3;
export const JOB_OFFER_ACTION_CHARS = 24;
/** A started job whose turn has not begun this long after the chat was free opens its card again. */
export const JOB_OFFER_START_MS = 60_000;

/** What the bot gives for one offer. */
export interface JobOfferInput {
  /** The job, as the card's title. */
  title: string;
  /** One line why. */
  reason: string;
  /** What the bot is told to do on Start. Never shown. */
  instructions: string;
  /** Its own word for Start, at most JOB_OFFER_ACTION_CHARS. */
  action?: string;
  /** Missing or unknown: a lightbulb. */
  icon?: JobOfferIcon;
  /** An https address whose site icon takes the icon's place. */
  siteUrl?: string;
}

/** `open` again with `notStarted` when a start never became a turn. A skipped offer can still be started. */
export type JobOfferState = "open" | "started" | "skipped";

export interface JobOffer extends Omit<JobOfferInput, "instructions"> {
  id: string;
  state: JobOfferState;
  notStarted?: true;
}

/** `card.jobOffer` on an "options" message. The card's title and subtitle repeat the first offer, for the chat list. */
export interface JobOfferCardData {
  offers: JobOffer[];
}

/** The answer to a press on Start or Skip. */
export interface JobOfferAnswer {
  offer: JobOffer;
}

/** The tool a look writes to the person with. It is refused outside a look. */
export const CHECK_IN_MESSAGE_TOOL = "check_in_message";
export interface CheckInMessageArgs {
  /** The message, as the bot's own words in its chat. */
  text: string;
  /** A few words that finish "Told you: ", for the list of looks. */
  about: string;
  offers?: JobOfferInput[];
}

/** `GET` and `PUT /api/main-bot`, both ways. null: nobody chose, so mainBotOf's rule decides. */
export interface MainBotChoice {
  botId: string | null;
}

export interface MainBotCandidate {
  id: string;
  hidden?: boolean;
  defaultBot?: object;
  chiefOfStaff?: boolean;
  section?: string | null;
}

/** The person's choice while that bot is here and not hidden, else the built-in Tako, else the Chief of Staff outside
 * any section, else the first Chief of Staff. */
export function mainBotOf<T extends MainBotCandidate>(bots: readonly T[], chosen: string | null | undefined): T | undefined {
  const shown = bots.filter((bot) => !bot.hidden);
  const chiefs = shown.filter((bot) => bot.chiefOfStaff);
  return shown.find((bot) => bot.id === chosen)
    ?? shown.find((bot) => bot.defaultBot)
    ?? chiefs.find((bot) => !bot.section?.trim())
    ?? chiefs[0];
}
