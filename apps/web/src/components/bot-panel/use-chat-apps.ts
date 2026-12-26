import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { Bot } from "@/state/store";
import type { MessengerPlatform, MessengersStatus, MessengerStatus } from "../../../../../packages/shared/messengers";
import { useBotEditor } from "../bot-settings/BotEditorContext";

const known = new Map<string, readonly MessengerStatus[]>();
const watchers = new Set<() => void>();
const subscribe = (watch: () => void) => { watchers.add(watch); return () => { watchers.delete(watch); }; };
function learn(botId: string, apps: readonly MessengerStatus[]): void {
  known.set(botId, apps);
  for (const watch of Array.from(watchers)) watch();
}

export type ChatAppChange = { connect: string } | { letIn: string } | { remove: string } | "disconnect";

function requestFor(change: ChatAppChange): { path: string; method: string; body?: string } {
  if (change === "disconnect") return { path: "", method: "DELETE" };
  if ("connect" in change) return { path: "", method: "PUT", body: JSON.stringify({ token: change.connect }) };
  if ("letIn" in change) return { path: "/allowed", method: "POST", body: JSON.stringify({ id: change.letIn }) };
  return { path: `/allowed/${encodeURIComponent(change.remove)}`, method: "DELETE" };
}

export function useChatApps(bot: Pick<Bot, "id">, everyMs?: number) {
  const { request } = useBotEditor();
  const read = () => known.get(bot.id);
  const apps = useSyncExternalStore(subscribe, read, read);
  const [failed, setFailed] = useState<string | null>(null);
  const changes = useRef(0);
  const path = `/api/bots/${bot.id}/messengers`;

  const load = useCallback(async () => {
    const before = changes.current;
    try {
      const { platforms } = await request<MessengersStatus>(path, { background: true });
      if (before !== changes.current) return;
      learn(bot.id, platforms);
      setFailed(null);
    } catch (error) {
      setFailed(friendlyError(error, t("chatApps.loadFailed")));
    }
  }, [bot.id, path, request]);

  useEffect(() => {
    void load();
    if (!everyMs) return;
    const timer = setInterval(() => void load(), everyMs);
    return () => clearInterval(timer);
  }, [load, everyMs]);

  useRereadOn(["chat-apps"], () => void load());

  const change = async (app: MessengerPlatform, what: ChatAppChange): Promise<string | null> => {
    const { path: rest, ...init } = requestFor(what);
    changes.current++;
    try {
      const next = await request<MessengerStatus>(`${path}/${app}${rest}`, { ...init, timeoutMs: 60_000 });
      learn(bot.id, (known.get(bot.id) ?? []).map((one) => (one.platform === app ? next : one)));
      return null;
    } catch (error) {
      return friendlyError(error, t("chatApps.changeFailed"));
    } finally {
      changes.current++;
    }
  };

  return { apps, failed, load, change };
}

export function stateLine(app: MessengerStatus): string {
  if (app.state === "not_connected") return t("chatApps.notConnected");
  if (app.state === "error") return t("chatApps.notWorking");
  if (!app.owner) return t("chatApps.notFinished");
  return app.waiting.length > 0 ? t("chatApps.groupsWaiting", { count: app.waiting.length }) : app.handle ?? "";
}
