import type { WireCommand } from "../../../packages/shared/bot-work.ts";
import { OUTPUT_READ_CHARS, safeCommand, safeOutput, type Printed } from "../command-text.ts";
import { newId, type ProviderAdapter } from "../contracts.ts";

const LISTED_AFTER_MS = 5_000;
const ENDED_KEPT = 20;

export interface CommandStart {
  threadId: string;
  command: string;
  description?: string;
  startedAt: number;
  stop(): Promise<boolean>;
  readOutputFile?(): Promise<Printed | null>;
}

export interface EngineCommand {
  print(text: string): void;
  replaceIfLonger(text: string): void;
  end(state: "done" | "failed" | "stopped"): void;
  withdraw(): void;
}

interface Entry {
  wire: WireCommand;
  start: CommandStart;
  listed: boolean;
  stopAsked: boolean;
  printed: Printed;
  lastRead: Promise<void>;
}

const lastPart = (text: string, startCut: boolean): Printed =>
  text.length > OUTPUT_READ_CHARS ? { text: text.slice(-OUTPUT_READ_CHARS), startCut: true } : { text, startCut };

export function createEngineCommands() {
  const threads = new Map<string, Map<string, Entry>>();
  const listeners = new Set<(threadId: string) => void>();
  const changed = (threadId: string) => { for (const listener of listeners) listener(threadId); };
  const listedOf = (threadId: string) => [...threads.get(threadId)?.values() ?? []].filter((entry) => entry.listed);
  const find = (threadId: string, id: string) => { const entry = threads.get(threadId)?.get(id); return entry?.listed ? entry : undefined; };

  const refresh = async (entry: Entry) => {
    const read = await entry.start.readOutputFile?.();
    if (read) entry.printed = read;
  };

  const commands: NonNullable<ProviderAdapter["commands"]> = {
    list: (threadId) => listedOf(threadId).map((entry) => entry.wire),
    async output(threadId, id) {
      const entry = find(threadId, id);
      if (!entry) return null;
      await (entry.wire.state === "running" ? refresh(entry) : entry.lastRead);
      return safeOutput(entry.printed);
    },
    async stop(threadId, id) {
      const entry = find(threadId, id);
      if (entry?.wire.state !== "running") return false;
      entry.stopAsked = true;
      const stopping = await entry.start.stop();
      if (!stopping) entry.stopAsked = false;
      return stopping;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };

  const start = (input: CommandStart): EngineCommand => {
    const { threadId, startedAt } = input;
    const command = safeCommand(input.command), id = newId();
    const entry: Entry = {
      wire: { id, label: safeCommand(input.description?.trim() || "") || command, command, startedAt, state: "running", canStop: true },
      start: input, listed: false, stopAsked: false, printed: { text: "", startCut: false }, lastRead: Promise.resolve(),
    };
    const thread = threads.get(threadId) ?? new Map<string, Entry>();
    threads.set(threadId, thread.set(id, entry));
    const listing = setTimeout(() => {
      entry.listed = true;
      changed(threadId);
    }, Math.max(0, startedAt + LISTED_AFTER_MS - Date.now()));
    listing.unref?.();
    const withdraw = () => {
      clearTimeout(listing);
      thread.delete(id);
    };
    return {
      print(text) { entry.printed = lastPart(entry.printed.text + text, entry.printed.startCut); },
      replaceIfLonger(text) { if (text.length > entry.printed.text.length) entry.printed = lastPart(text, false); },
      end(state) {
        if (entry.wire.state !== "running") return;
        if (!entry.listed) return withdraw();
        entry.wire = { ...entry.wire, state: state === "failed" && entry.stopAsked ? "stopped" : state, endedAt: Date.now(), canStop: false };
        entry.lastRead = refresh(entry);
        const ended = [...thread].filter(([, { wire }]) => wire.state !== "running").sort(([, a], [, b]) => a.wire.endedAt! - b.wire.endedAt!);
        for (const [old] of ended.slice(0, -ENDED_KEPT)) thread.delete(old);
        changed(threadId);
      },
      withdraw,
    };
  };

  return { commands, start };
}

export type EngineCommands = ReturnType<typeof createEngineCommands>;
