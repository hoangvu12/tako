import { useEffect, useRef, useState } from "react";

import { api, useStore, type Action, type Bot } from "@/state/store";
import { withTaskSettings } from "@/state/thread-stamps";

export type OwnerRecord = "here" | "reading" | "unreachable";
type Listed = Pick<Bot, "id" | "threadId" | "fromIndex" | "recordStale" | "deviceOffline" | "tasks">;

const reading = new Map<string, Promise<unknown>>();
function readOnce<T>(path: string): Promise<T> {
  let read = reading.get(path);
  if (!read) {
    read = api<T>(path).finally(() => reading.delete(path));
    reading.set(path, read);
  }
  return read as Promise<T>;
}

function applied(answer: Bot, shown: Listed): Action {
  const { defaultBot: _default, sidebarHidden: _hidden, chiefOfStaff: _chief, messages: _messages, ...settings } = answer;
  return { type: "botPatched", bot: { ...settings, threadId: shown.threadId, tasks: withTaskSettings(answer.tasks, shown.tasks ?? []), fromIndex: undefined, recordStale: undefined } };
}

export function useOwnerRecord(listed: Listed | undefined): OwnerRecord {
  const { dispatch } = useStore();
  const [unreachable, setUnreachable] = useState(false);
  const shown = useRef(listed);
  shown.current = listed;

  const wantsRead = Boolean(listed?.fromIndex || listed?.recordStale);

  useEffect(() => {
    if (!listed || !wantsRead) return;
    let current = true;
    setUnreachable(false);
    readOnce<{ bot: Bot }>(`/api/bots/${encodeURIComponent(listed.id)}`).then((answer) => {
      if (current) dispatch(applied(answer.bot, shown.current ?? listed));
    }, () => { if (current) setUnreachable(true); });
    return () => { current = false; };
  }, [listed?.id, wantsRead, listed?.deviceOffline, dispatch]);

  return !listed?.fromIndex ? "here" : unreachable ? "unreachable" : "reading";
}
