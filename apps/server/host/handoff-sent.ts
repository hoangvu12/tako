import type { HandoffView } from "../coordinator.ts";
import { peerDeliveryReceipt, type PeerDeliveryReceipt } from "../peer-delivery.ts";
import { serverLine } from "../server-lines.ts";
import type { Message } from "../store.ts";
import type { RemoteThread } from "../teammates/teammates.ts";

type Who = { id: string; name: string; color: string };

export function startedOrWaiting(receipt: PeerDeliveryReceipt, node: HandoffView | undefined, waiting: (node: HandoffView) => string): PeerDeliveryReceipt {
  if (node?.status === "running") return peerDeliveryReceipt({ ...receipt, outcome: "started", detail: `${receipt.detail}; ${receipt.botName ?? "the teammate"} started it now` });
  if (node?.status === "queued") return peerDeliveryReceipt({ ...receipt, detail: `${receipt.detail}; ${waiting(node)}` });
  return receipt;
}

export function awayStart(name: string, thread: RemoteThread | undefined): string {
  if (thread === "idle") return `${name} starts it there now`;
  if (thread === "busy") return `${name}'s thread there has work going: if it is still busy when this arrives, this does not start and you hear back why`;
  if (thread === "full") return `it runs there as ${name} once ${name} is free of its other work there`;
  return `it runs there as ${name}`;
}

/** A brief as the opened exchange shows it: its own lines, capped like a teammate's reply. */
export function briefText(brief: string, max = 2_000): string {
  const text = brief.trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** `brief`: already redacted; the row shows "Sender → Recipient: brief". */
export function sentRow(input: { sender: Who; recipient: Who; threadId: string; title?: string; reason?: string; doneWhen?: string;
  language?: string; brief?: string }): Omit<Message, "id" | "at"> {
  const { sender, recipient, threadId, language } = input;
  return {
    role: "bot", kind: "activity",
    from: { botId: sender.id, name: sender.name, color: sender.color },
    tool: {
      name: serverLine(language, "server.teammates.sent", { bot: recipient.name }),
      ok: true, ...(input.reason ? { output: input.reason } : {}),
    },
    ...(input.doneWhen ? { doneWhen: input.doneWhen } : {}),
    ...(input.brief?.trim() ? { handoff: { phase: "sent" as const, from: { botId: sender.id, name: sender.name, color: sender.color },
      to: { botId: recipient.id, name: recipient.name, color: recipient.color }, text: briefText(input.brief) } } : {}),
    threadRef: { botId: recipient.id, threadId, title: input.title ?? serverLine(language, "server.teammates.teammateWork") },
  };
}

/** The row a requester's conversation shows when a teammate's work comes back, in that conversation's language. */
export function teammateResultRow(language: string | undefined, child: { status: string; result: string }, botName: string | undefined,
  problem: string | null | undefined): string {
  if (problem) return serverLine(language, "server.teammates.resultWithheld", { problem });
  const bot = botName ?? serverLine(language, "server.teammates.teammate");
  if (child.status === "completed") return serverLine(language, "server.teammates.replied", { bot });
  const key = child.status === "failed" ? "server.teammates.failed" : child.status === "cancelled" ? "server.teammates.cancelled" : "server.teammates.other";
  return serverLine(language, key, { bot, status: child.status, detail: child.result.split("\n", 1)[0]!.slice(0, 180) });
}
