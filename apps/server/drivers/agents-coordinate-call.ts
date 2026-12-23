import { oversizedBrief, peerBrief } from "../peer-brief.ts";
import type { ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

const GONE = ["thread", "rework", "answers", "device"];

/** What the server is asked to send, from the arguments a model wrote. */
export function coordinateCall(args: Json): { request: Json } | ToolCallResult {
  const given: Json = Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined && value !== null));
  const old = GONE.filter((key) => given[key] !== undefined);
  if (old.length) {
    return { text: `coordinate_bots takes no ${old.join(" or ")}. To change, answer or repeat work you already gave, send its id as job (from the receipt or list_threads) with your message. New work takes bot_ids, title and message, and goes to the bot's own device by itself.`, isError: true };
  }
  const ids = given.bot_ids ?? given.botIds, doneWhen = given.done_when ?? given.doneWhen;
  const optional = (key: string, type: "boolean" | "string") => given[key] === undefined || typeof given[key] === type;
  const usable = (given.job === undefined ? Array.isArray(ids) && ids.length > 0 : ids === undefined || Array.isArray(ids))
    && (ids === undefined || (ids as unknown[]).every((id) => typeof id === "string"))
    && (given.files === undefined || (Array.isArray(given.files) && given.files.every((path) => typeof path === "string")))
    && typeof given.message === "string" && given.message.trim().length > 0
    && (given.reply === undefined || given.reply === "resume" || given.reply === "none")
    && optional("consult", "boolean") && optional("in_my_folder", "boolean")
    && (given.isolation === undefined || given.isolation === "shared" || given.isolation === "worktree")
    && (doneWhen === undefined || typeof doneWhen === "string") && optional("expecting", "string") && optional("context", "string") && optional("reason", "string") && optional("title", "string") && optional("job", "string")
    && (given.mode === undefined || given.mode === "async" || given.mode === "wait")
    && (given.output_schema === undefined || (typeof given.output_schema === "object" && !Array.isArray(given.output_schema)));
  if (!usable) {
    return {
      text: `coordinate_bots takes snake_case arguments: message, with bot_ids (an array of 1-4 bot ids) and title for new work, or job (the id of a job) for one that exists; files (an array of up to 10 full paths), reason, reply ("resume" or "none"), consult (true or false), in_my_folder (true or false), isolation ("shared" or "worktree"), mode ("async" or "wait"), expecting, context, done_when and output_schema (a JSON Schema object) are optional. Received: ${Object.keys(args).join(", ") || "none"}.`,
      isError: true,
    };
  }
  const brief = peerBrief(given.message as string, given);
  const oversized = oversizedBrief(brief);
  if (oversized) return { text: oversized, isError: true };
  return { request: {
    botIds: ids, message: brief, title: given.title, job: given.job, files: given.files, reply: given.reply, consult: given.consult, inMyFolder: given.in_my_folder, isolation: given.isolation,
    doneWhen, mode: given.mode, outputSchema: given.output_schema, ...(typeof given.expecting === "string" && given.expecting.trim() ? { expecting: true } : {}),
  } };
}
