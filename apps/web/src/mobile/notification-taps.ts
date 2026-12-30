import type { MobileOpenTarget } from "../../../../packages/shared/mobile-link";

export interface NativeAction {
  actionId: string;
  data: Record<string, unknown>;
}

const ID = /^[\w:.-]{1,128}$/;
const id = (value: unknown) => (typeof value === "string" && ID.test(value) ? value : undefined);

export function tappedChat(data: Record<string, unknown>): MobileOpenTarget | null {
  const threadId = id(data.threadId), botId = id(data.botId), environmentId = id(data.environmentId);
  return threadId && botId ? { threadId, botId, ...(environmentId ? { environmentId } : {}) } : null;
}

export function fromBotHost(data: Record<string, unknown>): boolean {
  return typeof data.kind === "string" && typeof data.threadId === "string" && typeof data.botId === "string";
}

export function linkTarget(data: Record<string, unknown>): MobileOpenTarget {
  const target: MobileOpenTarget = {};
  const fields = { env: "environmentId", bot: "botId", thread: "threadId", message: "messageId" } as const;
  for (const [field, key] of Object.entries(fields)) {
    if (typeof data[field] === "string") target[key] = data[field];
  }
  switch (data.view) {
    case "chat": case "computer": case "profile": case "routines": case "settings": case "notifications":
      target.view = data.view;
  }
  return target;
}

const NOT_A_CHAT = new Set(["read", "badge"]);

export function pushedChat(data: Record<string, unknown>): MobileOpenTarget | null {
  return fromBotHost(data) && !NOT_A_CHAT.has(String(data.kind)) ? tappedChat(data) : null;
}

const KEPT = 8;

export function createNotificationTaps() {
  const actionListeners = new Set<(action: NativeAction) => void>();
  const openListeners = new Set<(target: MobileOpenTarget) => void>();
  const actions: NativeAction[] = [];
  const opens: MobileOpenTarget[] = [];
  const keep = <T,>(list: T[], item: T) => { list.push(item); if (list.length > KEPT) list.shift(); };

  return {
    feed(action: NativeAction) {
      if (action.actionId !== "tap" || fromBotHost(action.data)) {
        if (actionListeners.size) for (const listener of actionListeners) listener(action);
        else keep(actions, action);
        return;
      }
      const target = linkTarget(action.data);
      if (openListeners.size) for (const listener of openListeners) listener(target);
      else keep(opens, target);
    },
    onAction(listener: (action: NativeAction) => void): () => void {
      actionListeners.add(listener);
      for (const action of actions.splice(0)) listener(action);
      return () => { actionListeners.delete(listener); };
    },
    waiting(): boolean {
      return actions.length > 0 || opens.length > 0;
    },
    onOpen(listener: (target: MobileOpenTarget) => void): () => void {
      openListeners.add(listener);
      for (const target of opens.splice(0)) listener(target);
      return () => { openListeners.delete(listener); };
    },
  };
}
