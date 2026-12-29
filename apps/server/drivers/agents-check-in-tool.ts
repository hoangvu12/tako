import {
  CHECK_IN_HAND_IN_TOOL, CHECK_IN_LIST_TOOL, CHECK_IN_MESSAGE_TOOL, CHECK_IN_NOTE_CHARS, CHECK_IN_READ_TOOL, CHECK_IN_READABLE, CHECK_IN_REPORT_CHARS,
  JOB_OFFER_ACTION_CHARS, JOB_OFFER_ICONS, LOOK_TEXT_CHARS, LOOK_TEXTS, MAX_JOB_OFFERS, type CheckInPart,
} from "../../../packages/shared/check-in.ts";
import { TO_DO_CHARS, TO_DO_STATES, TO_DO_WAITS_FOR } from "../../../packages/shared/to-do.ts";
import { TOOL_BRIDGE_ENV } from "./agents-bridge.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";
import { PURCHASE_TOOL_NAMES } from "./agents-purchase-tools.ts";
import { READ_PAGES_TOOL } from "./agents-read-pages.ts";

export const CHECK_IN_PATHS = {
  [CHECK_IN_READ_TOOL]: "/api/internal/check-in/read",
  [CHECK_IN_HAND_IN_TOOL]: "/api/internal/check-in/hand-in",
  [CHECK_IN_LIST_TOOL]: "/api/internal/check-in/list",
  [CHECK_IN_MESSAGE_TOOL]: "/api/internal/check-in/message",
} as const;
type CheckInTool = keyof typeof CHECK_IN_PATHS;
export const isCheckInTool = (name: string): name is CheckInTool => Object.hasOwn(CHECK_IN_PATHS, name);

const READING = ["session_search", "read_file", "recall_memory", "web_search_many", READ_PAGES_TOOL, CHECK_IN_READ_TOOL];
export const CHECK_IN_TOOLS: Readonly<Record<CheckInPart, ReadonlySet<string>>> = {
  helper: new Set([...READING, CHECK_IN_HAND_IN_TOOL]),
  "main-bot": new Set([...READING, CHECK_IN_LIST_TOOL, "memory_update", CHECK_IN_MESSAGE_TOOL, ...PURCHASE_TOOL_NAMES]),
};

export const checkInToolsEnv = (env: Record<string, string>, part: CheckInPart): Record<string, string> => ({ ...env, TAKO_CHECK_IN: part, [TOOL_BRIDGE_ENV]: "0" });

export async function callCheckInTool(name: CheckInTool, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse(CHECK_IN_PATHS[name], { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text) } : { text: String(body.error ?? "That did not work."), isError: true };
}

const linesForThem = (description: string) => ({ type: "array", maxItems: LOOK_TEXTS, items: { type: "string", minLength: 1 }, description: `${description} Each under ${LOOK_TEXT_CHARS} characters.` });

const READ_DEFINITION = {
  name: CHECK_IN_READ_TOOL,
  description: "Read what earlier check-ins left: notes (your own notes of the last 14 days, newest first), list (the to-do list with full notes), or archive (what left the list: settled, a double, or removed by the person).",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      what: { type: "string", enum: [...CHECK_IN_READABLE] },
      query: { type: "string", maxLength: 200, description: "Only entries with all of these words." },
    },
    required: ["what"],
  },
};

const HAND_IN_DEFINITION = {
  name: CHECK_IN_HAND_IN_TOOL,
  description: "End your look, once, as the last thing you do. Give report, or quietBecause when nothing is new and useful. asked and found are for the person to read: plain text in their language, spoken to them as \"you\", never \"they\".",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      asked: { ...linesForThem("The questions this look had: \"Can I save you time or money?\"."), minItems: 1 },
      found: linesForThem("What you found: \"The desk you bought is $80 cheaper now\". Empty when nothing."),
      note: {
        type: "object",
        additionalProperties: false,
        description: "For your next look, which knows only this.",
        properties: {
          found: { type: "string", maxLength: CHECK_IN_NOTE_CHARS, description: "What you learned, how sure, from which source." },
          checked: { type: "string", maxLength: CHECK_IN_NOTE_CHARS, description: "What you read and up to when, and what you could not read." },
          goOn: { type: "string", maxLength: CHECK_IN_NOTE_CHARS, description: "Open leads and where to go on. Empty when there are none." },
        },
        required: ["found", "checked", "goOn"],
      },
      report: { type: "string", minLength: 1, maxLength: CHECK_IN_REPORT_CHARS, description: "For the main bot: every new and useful find, most pressing first." },
      quietBecause: { type: "string", minLength: 1, maxLength: 1000, description: "Instead of report: why there is nothing to report." },
    },
    required: ["asked", "found", "note"],
  },
};

const LIST_DEFINITION = {
  name: CHECK_IN_LIST_TOOL,
  description: "Keep your to-do list for the person right. Without item it adds something new, which needs name and source; with item it changes, finishes (done) or drops what is on the list. sameAs marks item as a double of another one.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      item: { type: "string", maxLength: 120, description: "Its id." },
      name: { type: "string", minLength: 1, maxLength: TO_DO_CHARS.name, description: "\"Send Asha the deck\"." },
      line: { type: "string", maxLength: TO_DO_CHARS.line, description: "Where it stands, in one line for them, with where it came from when they would wonder: \"The shop asked by email on January 4\"." },
      nextStep: { type: "string", maxLength: TO_DO_CHARS.nextStep },
      notes: { type: "string", maxLength: TO_DO_CHARS.notes, description: "What you need to go on with it, prepared work included. Replaces the notes that are there." },
      waitsFor: { type: ["string", "null"], enum: [...TO_DO_WAITS_FOR, null], description: "Who moves next; bot is you." },
      state: { type: "string", enum: [...TO_DO_STATES] },
      canActNow: { type: "boolean", description: "Whether anything useful can be done before something changes." },
      heldUpBy: { type: "array", maxItems: 20, items: { type: "string" }, description: "Ids of open items that have to be done first." },
      due: { type: ["string", "null"], description: "2027-01-05. null takes it away." },
      checkAgain: { type: ["string", "null"], description: "When to look at it again, local: 2027-01-05 or 2027-01-05T10:00. null takes it away." },
      source: { type: "string", minLength: 1, maxLength: TO_DO_CHARS.source, description: "Where you found it: \"Email from the shop, 4 January\"." },
      sameAs: { type: "string", description: "The id of the item it is a double of." },
    },
  },
};

const MESSAGE_DEFINITION = {
  name: CHECK_IN_MESSAGE_TOOL,
  description: "Write to the person from this check-in, once: it reaches your chat with them when this turn ends, or when their quiet hours are over. Give text and about, or only takeBack. offers are jobs you could do about it, each with a Start and a Skip button; nothing is done until they press Start.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      text: { type: "string", minLength: 1, maxLength: 4000, description: "The message, in your own words." },
      about: { type: "string", minLength: 1, description: "A few words in their language that finish \"Told you: \", like \"Asha moved Thursday's call\"." },
      takeBack: { type: "boolean", enum: [true], description: "Takes back your message that still waits to go out." },
      urgent: { type: "boolean", description: "Only when waiting for a later chance costs money, misses a deadline or breaks a plan. It goes out also when today's messages are used up." },
      goodUntil: { type: "string", description: "When the message hangs on a day or time: the last day or time it is still of use to them, local: 2027-01-05 or 2027-01-05T10:00." },
      offers: {
        type: "array",
        maxItems: MAX_JOB_OFFERS,
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string", minLength: 1, maxLength: 120, description: "The job." },
            reason: { type: "string", minLength: 1, maxLength: 240, description: "One line why." },
            instructions: { type: "string", minLength: 1, maxLength: 8000, description: "What you do on Start, with everything needed to do it. They don't see this." },
            action: { type: "string", minLength: 1, maxLength: JOB_OFFER_ACTION_CHARS, description: "Your word for Start, like \"Write reply\"." },
            icon: { type: "string", enum: [...JOB_OFFER_ICONS] },
            siteUrl: { type: "string", maxLength: 2048, pattern: "^https://", description: "A site whose icon to show instead." },
          },
          required: ["title", "reason", "instructions"],
        },
      },
    },
  },
};

export const CHECK_IN_TOOL_DEFINITIONS = [READ_DEFINITION, HAND_IN_DEFINITION, LIST_DEFINITION, MESSAGE_DEFINITION];
