import { z } from "zod";

import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { handedAt, handedSchema } from "../host/handed-on.ts";
import { newSinceLastHandOver, passedOnFrom, passedOnSchema, passOnToFollowUp, type PersonWords } from "../passed-on.ts";
import { workOriginSchema, type WorkOrigin } from "../peer-provenance.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import { queueSteeredMessage } from "../steer-queue.ts";
import type { BotRecord, Store } from "../store.ts";

type Parent = { botId: string; threadId: string };

export interface ThreadFamilies {
  started: ReadonlyArray<{ threadId: string; deviceId: string; parent: Parent }>;
  hosted: ReadonlyArray<{ threadId: string; bot: { botId: string }; parentDeviceId: string; parent: Parent }>;
}

export const threadMessage = linkRoute("thread-message",
  z.object({
    from: z.object({ botId: z.string().min(1), botName: z.string(), threadId: z.string().min(1), label: z.string(), device: z.string() }),
    toThreadId: z.string().min(1),
    siblingOf: z.string().min(1).optional(),
    text: z.string().trim().min(1).max(100_000),
    origin: workOriginSchema,
    passedOn: passedOnSchema.optional(),
    handed: handedSchema.optional(),
  }),
  z.object({ label: z.string(), device: z.string(), running: z.boolean() }));

const threadMessagePlace = linkRoute("thread-message-place",
  z.object({ fromThreadId: z.string().min(1), toThreadId: z.string().min(1) }),
  z.object({ deviceId: z.string().nullable() }));

type Sent = z.output<typeof threadMessage.output>;
type Relation = "parent" | "child" | "sibling";

const FROM: Record<Relation, string> = { parent: "your parent thread", child: "your child thread", sibling: "your sibling thread" };

const notFamily = (threadId: string) =>
  `Thread ${threadId} is not in this thread's family. A thread can message only its parent, the threads it started on other devices, and its siblings (the other threads its parent started there).`;

export interface ThreadMessagesDeps {
  link: DeviceLink;
  store: Pick<Store, "bot" | "taskByThread" | "activePath" | "appendMessage">;
  families: ThreadFamilies;
  threadBusy(botId: string, threadId: string): boolean;
  whyNotAgainHere(threadId: string): string | null;
  drainQueue(): void;
}

export function createThreadMessages({ link, store, families, threadBusy, whyNotAgainHere, drainQueue }: ThreadMessagesDeps) {
  const label = (botId: string, threadId: string) => {
    const task = store.taskByThread(botId, threadId);
    return task ? `#${task.title}` : `@${store.bot(botId)?.name ?? botId}`;
  };

  function deliver(botId: string, threadId: string, relation: Relation, input: z.output<typeof threadMessage.input>): Sent {
    const bot = store.bot(botId);
    if (!bot || (!store.taskByThread(botId, threadId) && bot.threadId !== threadId)) throw new DeviceLinkError(404, `Thread ${threadId} was deleted.`);
    const { from } = input;
    const text = `From ${FROM[relation]} ${from.label} on ${from.device} [thread id: ${from.threadId}]:\n\n${input.text}`;
    const running = threadBusy(botId, threadId), refused = running ? null : whyNotAgainHere(threadId);
    if (refused) throw new DeviceLinkError(409, refused);
    queueSteeredMessage(botId, threadId, text, {
      peerAsk: { botId: from.botId, name: from.botName, ...input.handed },
      origin: input.origin,
      ...(relation !== "child" && input.passedOn ? { passedOn: newSinceLastHandOver(store.activePath(threadId), passedOnFrom(input.origin, input.passedOn)) } : {}),
      prompt: `${text}\n\n(This comes from another thread of the same work, not the person's words. To answer it, call message_thread with thread id ${from.threadId}.)`,
    });
    drainQueue();
    return { label: label(botId, threadId), device: link.name, running };
  }

  const startedOn = (deviceId: string, threadId: string) => families.started.find((record) => record.threadId === threadId && record.deviceId === deviceId);
  const siblingOf = (sender: ThreadFamilies["started"][number], threadId: string) => families.started.find((record) => record.threadId === threadId && record.threadId !== sender.threadId
    && record.parent.botId === sender.parent.botId && record.parent.threadId === sender.parent.threadId);
  const childOf = (bot: BotRecord, threadId: string, childId: string) => families.started.find((record) => record.threadId === childId && record.parent.botId === bot.id && record.parent.threadId === threadId);
  const startedFrom = (bot: BotRecord, threadId: string) => families.hosted.find((record) => record.threadId === threadId && record.bot.botId === bot.id)?.parentDeviceId;

  link.handle(threadMessagePlace, async ({ fromThreadId, toThreadId }, caller) => {
    const sender = startedOn(caller.id, fromThreadId);
    return { deviceId: sender ? sender.parent.threadId === toThreadId ? link.id : siblingOf(sender, toThreadId)?.deviceId ?? null : null };
  });

  async function deviceOf(from: BotRecord, fromThreadId: string, toThreadId: string): Promise<string | undefined> {
    const child = childOf(from, fromThreadId, toThreadId), relay = startedFrom(from, fromThreadId);
    if (child || !relay) return child?.deviceId;
    return (await link.call(relay, threadMessagePlace, { fromThreadId, toThreadId })).deviceId ?? undefined;
  }

  link.handle(threadMessage, async (input, caller) => {
    const toChild = families.hosted.find((record) => record.threadId === input.toThreadId && record.parentDeviceId === caller.id && record.parent.threadId === (input.siblingOf ?? input.from.threadId));
    if (toChild) return deliver(toChild.bot.botId, toChild.threadId, input.siblingOf ? "sibling" : "parent", input);
    const sender = input.siblingOf ? undefined : startedOn(caller.id, input.from.threadId);
    if (sender && input.toThreadId === sender.parent.threadId) return deliver(sender.parent.botId, sender.parent.threadId, "child", input);
    const sibling = sender && siblingOf(sender, input.toThreadId);
    if (sibling) return link.call(sibling.deviceId, threadMessage, { ...input, siblingOf: sender.parent.threadId });
    throw new DeviceLinkError(403, notFamily(input.toThreadId));
  });

  async function send(from: BotRecord, fromThreadId: string, origin: WorkOrigin, personWords: PersonWords, body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const toThreadId = typeof body.thread_id === "string" ? body.thread_id.trim() : "";
    const text = typeof body.message === "string" ? body.message.trim() : "";
    if (!toThreadId || !text) return { status: 400, body: { error: "thread_id and message are required" } };
    const deviceId = childOf(from, fromThreadId, toThreadId)?.deviceId ?? startedFrom(from, fromThreadId);
    if (!deviceId) return { status: 403, body: { error: notFamily(toThreadId) } };
    let sent: Sent;
    try {
      sent = await link.call(deviceId, threadMessage, {
        from: { botId: from.id, botName: from.name, threadId: fromThreadId, label: label(from.id, fromThreadId), device: link.name },
        toThreadId, text, handed: handedAt(store.activePath(fromThreadId)), passedOn: personWords(passOnToFollowUp), origin: origin.kind === "user" ? { kind: "user", request: origin.request } : origin,
      });
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      return { status: error.status === 403 || error.status === 404 ? error.status : 502, body: { error: error.message } };
    }
    store.appendMessage(fromThreadId, {
      role: "bot", kind: "activity",
      tool: { name: serverLine(conversationLanguage(fromThreadId), "server.threadMessages.sent", { thread: sent.label, device: sent.device }), ok: true },
    });
    return { status: 200, body: sent };
  }

  return { send, deviceOf, label };
}
