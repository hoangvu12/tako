import { z } from "zod";

export const CONTROL_TOOL = "control";
export const MOST_STEPS = 100, LONGEST_WAIT_S = 60;

const TEXT = z.string();
const STEP = z.object({
  do: z.enum(["open", "press", "type", "choose", "key", "scroll", "wait", "read", "script"]),
  name: TEXT.optional(),
  near: TEXT.optional(),
  kind: TEXT.optional().describe("button, link, textbox, checkbox and so on, when a name alone is not clear."),
  number: z.number().int().positive().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  text: TEXT.optional(),
  url: TEXT.optional(),
  seconds: z.number().positive().max(LONGEST_WAIT_S).optional(),
  dialog: z.literal("accept").optional().describe("Answers OK to the box a page opens on this step. Only after you have seen what it asks."),
  promptText: TEXT.optional(),
}).strict();
export const CONTROL_INPUT = z.object({
  steps: z.array(STEP).min(1).max(MOST_STEPS),
}).strict();
export type Step = z.infer<typeof STEP>;

const { $schema: _schema, ...inputSchema } = z.toJSONSchema(CONTROL_INPUT) as Record<string, unknown>;

export const CONTROL_DEFINITION = {
  name: CONTROL_TOOL,
  description: `Works a website: runs your list of steps in order and answers with what happened. Put every step you can foresee into one list, over several pages too.
Steps: open (url: an address, or back, forward, reload), press (name), type (name, text; replaces what is in the field), choose (name, text: the option), key (text, such as Enter), scroll (text: down or up), wait (text that must show; seconds, 10 by default), read (near: only the line with that text; without it the whole page).
Something you name is waited for until it is there. To press something the moment a text shows, put wait and press in one list: the tool reacts at once, you would be too late.
script (text: JavaScript) is a step for repeating work, with loops. Ready functions in it: open(url), press(name, {near, kind, number}), type(name, text, {near}), choose(name, option, {near}), key("Enter"), waitFor(text, seconds = 10), read(near) for the line with that text or read() for the whole page, list() for the things that can be pressed or filled as [{number, kind, name, value, state, near}], question() for the text of an open question or null. All are async: use await. The value it returns is shown to you. In a loop, check question() after a press that may bring one up.
name is the exact text on the button, link or field. When several have the same name, add near: a text beside it, such as the row's. number from the last answer works too, only until the page changes. Things without a name are listed with what is beside them: press them by number. When a picture comes along, a thing that is only in the picture can be pressed by its place: x and y are a place in the last picture.
The answer always says what was done and what the page shows now, so no look or read is needed after a press. A list stops at the first step that fails and at a question that was not there before. "Not known" means no change was seen after a press: look before you press it again.`,
  inputSchema,
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
} as const;
