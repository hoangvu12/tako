/** The check-in: a few times a day a hidden helper that only reads finds out what matters to the person, and the main bot
 * decides what to do with its report. Also the job offer it may post (the Skip / Start card) and which bot is the main
 * one. */

export const LOOKS_PER_DAY = [12, 3, 1] as const;
export type LooksPerDay = (typeof LOOKS_PER_DAY)[number];
/** Local hours a look is due at, in the person's time zone. */
export const LOOK_HOURS: Readonly<Record<LooksPerDay, readonly number[]>> = { 12: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22], 3: [8, 13, 17], 1: [8] };
/** The local hour of the review at night, at every setting. */
export const REVIEW_HOUR = 3;
export const MAX_CHECK_IN_MESSAGES_A_DAY = 2;
/** Written to for this long without one answer, it pauses itself. */
export const CHECK_IN_PAUSE_AFTER_MS = 14 * 24 * 60 * 60_000;
export const CHECK_IN_COST_WINDOW_MS = 7 * 24 * 60 * 60_000;
export const LOOKS_KEPT_MS = 14 * 24 * 60 * 60_000;
/** The texts of a look that the person reads: how many of a kind, how long the bot is asked to stay, where they are cut. */
export const LOOK_TEXTS = 5;
export const LOOK_TEXT_CHARS = 150;
export const LOOK_TEXT_MAX_CHARS = 300;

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

/** Why a look ran, found by plain code. `at` is when it happened, or for a meeting when it starts or ended. `due` is a
 * list item's date, or the day of `checkAgain` when that is what came. */
export type CheckInWake =
  | { kind: "chat"; botId: string; name: string; at: number }
  | { kind: "app"; app: string; name: string; from?: string; at: number; meeting?: { title: string; when: "soon" | "over" } }
  | { kind: "promise"; text: string; due: string; checkAgain?: string };

/** A web page or search is an `app` with the id `web`, named by its site. */
export type CheckInRead =
  | { kind: "app"; app: string; name: string }
  | { kind: "chat"; botId: string; name: string }
  | { kind: "promises" }
  | { kind: "memory" };

/** What came of a report. `name` is the list item's, `text` the saved fact, `title` the offered job's. `acted`: done in
 * an app because they had allowed it; `said` is the start of what it sent, `isUnsure` when the app did not confirm it. */
export type CheckInDid =
  | { kind: "listed" | "updated" | "finished" | "dropped"; name: string }
  | { kind: "remembered"; text: string }
  | { kind: "prepared"; title: string }
  | { kind: "acted"; app: string; action: string; to?: string; said?: string; isUnsure?: true };

/** `told`: `about` finishes "Told you: ". `waits`: its message is written and goes out when quiet hours end (`until`) or
 * the chat is free; then it becomes `told`. `did`: no message, but `did` on the look says what it did. `quiet`: neither.
 * `skipped`: nothing was new, so no AI turn ran. */
export type CheckInOutcome =
  | { kind: "told"; about: string }
  | { kind: "waits"; about: string; until?: number }
  | { kind: "did" }
  | { kind: "quiet" }
  | { kind: "skipped"; why: "nothing-new" }
  | { kind: "failed"; error: string }
  | { kind: "paused" };

/** One line under Recent looks, written when the look ends. */
export interface CheckInLook {
  id: string;
  /** The first look (four weeks back), the catch-up on newly connected apps (`about` names them), the one look into
   * something a chat left open (`about` names the matter), or the review at night. Missing on a usual look. */
  kind?: "first" | "new-app" | "follow-up" | "review";
  about?: string;
  at: number;
  /** The main bot at that time. */
  botId: string;
  wokeBy: CheckInWake[];
  read: CheckInRead[];
  outcome: CheckInOutcome;
  /** The questions the helper asked itself, and what it found: plain text to the person ("you"), in their language, at
   * most LOOK_TEXTS each. Missing on a look without a finished helper. */
  asked?: string[];
  found?: string[];
  did?: CheckInDid[];
  /** Both turns together. 0 when no AI turn ran; an estimate from its tokens when the engine gave no price; null when neither is known. */
  costUsd: number | null;
  /** Steps it was not allowed to take, by the app's and the action's names. `why`: one sentence to the person, from the check
   * against their rules. Missing when no check ran, as in the part that only reads. */
  refused: Array<{ app: string; action: string; why?: string }>;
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
  quiet: QuietHours | null;
}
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
  /** Newest first, the last 14 days. */
  looks: CheckInLook[];
  /** The look that runs now; `at` is its start. */
  running: Pick<CheckInLook, "kind" | "about" | "at"> | null;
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

/** The two hidden turns of a look: the helper that only reads, and the main bot with its report. */
export type CheckInPart = "helper" | "main-bot";
export const CHECK_IN_READ_TOOL = "check_in_read";
export const CHECK_IN_HAND_IN_TOOL = "check_in_hand_in";
export const CHECK_IN_LIST_TOOL = "check_in_list";
export const CHECK_IN_MESSAGE_TOOL = "check_in_message";

export const CHECK_IN_READABLE = ["notes", "list", "archive"] as const;
export interface CheckInReadArgs {
  what: (typeof CHECK_IN_READABLE)[number];
  query?: string;
}

export const CHECK_IN_NOTE_CHARS = 12_000;
export const CHECK_IN_REPORT_CHARS = 16_000;
/** How the helper ends its look: with a report for the main bot, or with why there is none. */
export interface CheckInHandIn {
  asked: string[];
  found: string[];
  note: { found: string; checked: string; goOn: string };
  report?: string;
  quietBecause?: string;
}

export interface CheckInMessageArgs {
  /** The message, as the bot's own words in its chat. */
  text: string;
  /** A few words that finish "Told you: ", for the list of looks. */
  about: string;
  offers?: JobOfferInput[];
  /** Waiting for the next chance costs money, misses a deadline or breaks a plan. */
  urgent?: boolean;
  /** The last local day or time at which the message is still of use. */
  goodUntil?: string;
}
/** Takes back the message that still waits to go out. */
export interface CheckInTakeBack {
  takeBack: true;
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
