import { z } from "zod";

import type { HandoffView } from "../coordinator.ts";
import { PEER_MESSAGE_MAX } from "../peer-brief.ts";
import { peerName } from "../peer-roster.ts";
import { AUTHORITY } from "../provenance-label.ts";
import { composeRestart } from "../runtime/envelope.ts";
import type { StoppedBy } from "../../../packages/shared/bot-work.ts";
import type { BotRecord, Message } from "../store.ts";

/** Claude Code (seen in 2.1.326) saves an MCP result over about 25k tokens to a file instead of showing it; bytes, because CJK text runs
 * near one token per character. */
export const ASSIGNMENT_READ_MAX_BYTES = 30_000;
const ITEM_MAX_CHARS = 2_000;
const PAGE_ITEMS = 10;

const STATUS_WORDS: Record<HandoffView["status"], string> = {
  source: "running", queued: "queued, not started yet", running: "running", waiting: "waiting on its subagents or its own hand-offs",
  resume: "wrapping up", completed: "completed", failed: "failed", cancelled: "cancelled",
};
const statusWord = (node: HandoffView) => node.question ? "waiting on a question" : STATUS_WORDS[node.status];
const SETTLED = new Set<HandoffView["status"]>(["completed", "failed", "cancelled"]);

export type AssignmentView = "messages" | "activity";
export type ControlResult = { status: number; text?: string; error?: string };

export interface AssignmentControlDeps {
  node(id: string): HandoffView | undefined;
  name(botId: string): string | undefined;
  rows(threadId: string): readonly Message[];
  reachable(reader: BotRecord, readerThreadId: string, node: HandoffView): boolean;
  /** False where what it wrote is not here, or not for this bot. */
  readable(node: HandoffView): boolean;
  restart(id: string, note: string): boolean;
  cancel(id: string, reason: string, by: StoppedBy, byItsRequester: boolean): void;
}

type Asker = { sender: BotRecord; threadId: string };

export function delegatedBy(node: HandoffView, asker: { botId: string }, nodeOf: (id: string) => HandoffView | undefined): "requester" | "above" | undefined {
  const seen = new Set<string>();
  let up = node.parentId ? nodeOf(node.parentId) : undefined;
  for (let depth = 0; up && !seen.has(up.id); depth++) {
    if (up.botId === asker.botId) return depth === 0 ? "requester" : "above";
    seen.add(up.id);
    up = up.parentId ? nodeOf(up.parentId) : undefined;
  }
  return undefined;
}

function rowLine(row: Message, position: number, view: AssignmentView, helper: string): string | null {
  const said = row.text?.trim() ?? "";
  const clipped = (text: string) => text.length <= ITEM_MAX_CHARS ? text : `${text.slice(0, ITEM_MAX_CHARS - 1)}…`;
  if (row.kind === "text" && said) {
    const who = row.role === "user" ? row.peerAsk ? `@${peerName(row.peerAsk.name)}` : "person" : `@${peerName(row.from?.name ?? helper)}`;
    return `[${position}] ${who}: ${clipped(said)}`;
  }
  if (view === "messages") return null;
  if (row.kind === "activity" && row.tool) {
    const output = row.tool.output?.trim();
    return `[${position}] step: ${row.tool.name}${row.tool.ok === false ? " (failed)" : ""}${output ? `\n${clipped(output)}` : ""}`;
  }
  if (row.card) {
    const asked = [row.card.title, row.card.subtitle].filter(Boolean).join(": ");
    const outcome = row.card.answeredText !== undefined ? `answered: ${row.card.answeredText}` : row.card.answered ? String(row.card.answered) : "waiting";
    return `[${position}] card: ${clipped(asked)} (${outcome})`;
  }
  return null;
}

export function renderAssignmentRead(rows: readonly Message[], input: { header: string; view: AssignmentView; helper: string; before?: number; after?: number }): string {
  const lines = rows.flatMap((row, position) => {
    const line = rowLine(row, position, input.view, input.helper);
    return line === null ? [] : [{ position, line }];
  });
  const forward = input.after !== undefined;
  const window = forward
    ? lines.filter((one) => one.position > input.after!)
    : lines.filter((one) => input.before === undefined || one.position < input.before).reverse();
  const shown: typeof window = [];
  let bytes = Buffer.byteLength(input.header) + 200;
  for (const one of window) {
    if (shown.length >= PAGE_ITEMS) break;
    const size = Buffer.byteLength(one.line) + 1;
    if (shown.length > 0 && bytes + size > ASSIGNMENT_READ_MAX_BYTES) break;
    shown.push(one);
    bytes += size;
  }
  const more = shown.length < window.length ? shown.at(-1)!.position : undefined;
  const footer = shown.length === 0 ? (forward ? "Nothing after that position." : "Nothing yet.")
    : more === undefined ? (forward ? "That is the newest." : "That is the start.")
    : forward ? `More: after=${more}.` : `Older: before=${more}.`;
  return [input.header, ...shown.map((one) => one.line), footer].join("\n");
}

const ID = z.string().trim().regex(/^[\w-]{4,64}$/);
const MESSAGE = z.string().trim().min(1).max(PEER_MESSAGE_MAX);
const CONTROL_INPUT = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), id: ID, view: z.enum(["messages", "activity"]).optional(), before: z.number().int().min(0).optional(), after: z.number().int().min(-1).optional() }),
  z.object({ action: z.literal("restart"), id: ID, message: MESSAGE }),
  z.object({ action: z.literal("cancel"), id: ID, message: MESSAGE.optional() }),
]);

export function createAssignmentControl(deps: AssignmentControlDeps) {
  function owned(id: string, asker: Asker): { node: HandoffView; by: "requester" | "above"; helper: string } | ControlResult {
    const node = deps.node(id);
    if (!node) return { status: 404, error: `No job ${id} is known here: check the id against your coordinate_bots receipt or list_threads.` };
    const by = delegatedBy(node, { botId: asker.sender.id }, deps.node);
    if (!by) return { status: 403, error: `Job ${id} is not in work you handed out: only its requester and those above it reach it.` };
    if (!deps.reachable(asker.sender, asker.threadId, node)) return { status: 403, error: "That job cannot be reached from here now." };
    return { node, by, helper: deps.name(node.botId) ?? node.botId };
  }

  function read(asker: Asker, input: { id: string; view?: AssignmentView; before?: number; after?: number }): ControlResult {
    const found = owned(input.id, asker);
    if (!("node" in found)) return found;
    const { node, helper } = found;
    if (!deps.readable(node)) {
      return { status: 403, error: `What @${peerName(helper)} writes on job ${input.id} can't be read from here: ask with coordinate_bots job "${input.id}" instead.` };
    }
    const view = input.view ?? "messages";
    const header = `@${peerName(helper)} on job ${node.id} (${statusWord(node)}), ${view}${input.after === undefined ? ", newest first" : ""}:`;
    return { status: 200, text: renderAssignmentRead(deps.rows(node.threadId), { header, view, helper, ...input }) };
  }

  function restart(asker: Asker, input: { id: string; message: string }): ControlResult {
    const found = owned(input.id, asker);
    if (!("node" in found)) return found;
    const { node, helper } = found;
    const who = `@${peerName(helper)}`;
    if (!deps.restart(node.id, composeRestart(node.id, asker.sender.name, input.message, node.origin?.kind === "outside" ? AUTHORITY.info : AUTHORITY.behalf))) {
      return { status: 409, error: `${who} runs no turn on ${node.id} here now (${statusWord(node)}), so nothing was restarted. Send it a change with coordinate_bots job "${node.id}".` };
    }
    return { status: 200, text: `Stopped ${who}'s turn on ${node.id}; it starts again with your message. Its end still wakes you.` };
  }

  function cancel(asker: Asker, input: { id: string; reason?: string }): ControlResult {
    const found = owned(input.id, asker);
    if (!("node" in found)) return found;
    const { node, by, helper } = found;
    const who = `@${peerName(helper)}`;
    if (SETTLED.has(node.status)) return { status: 200, text: `${node.id} (${who}) already ${node.status}: it keeps its result, and there is nothing to stop.` };
    const given = input.reason?.trim() || undefined;
    deps.cancel(node.id, given ?? `Cancelled by @${peerName(asker.sender.name)}`, { kind: "bot", botId: asker.sender.id, name: asker.sender.name }, by === "requester");
    const parent = node.parentId ? deps.node(node.parentId) : undefined;
    const after = by === "requester" ? "Nothing comes back from it." : `@${peerName(deps.name(parent?.botId ?? "") ?? "its requester")}, which handed it out, hears it was stopped.`;
    return { status: 200, text: `Cancelled ${node.id} (${who}): its running and queued turns, the subagents it opened and its own hand-offs are stopped. ${after}` };
  }

  async function handle(asker: Asker, body: unknown): Promise<ControlResult> {
    const parsed = CONTROL_INPUT.safeParse(body);
    if (!parsed.success) return { status: 400, error: `Give the job id and an action: read (view messages or activity, before, after), restart (with a message of 1-${PEER_MESSAGE_MAX} characters), or cancel (message: why). To send it something, use coordinate_bots with job.` };
    const input = parsed.data;
    if (input.action === "read") return read(asker, input);
    if (input.action === "cancel") return cancel(asker, { id: input.id, reason: input.message });
    return restart(asker, input);
  }

  return { read, restart, cancel, handle };
}
