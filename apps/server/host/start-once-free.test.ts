import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { startChecklist, tick, type Checklist } from "../batch-checklist.ts";
import type { RuntimeEvent } from "../contracts.ts";
import type { WatchedTurn } from "../turn-watchdog.ts";
import { createBatchContinue } from "./batch-continue.ts";
import { createCutOffContinue } from "./cut-off-continue.ts";
import { createReconnectResume } from "./reconnect-resume.ts";
import { createSilenceRestart } from "./silence-restart.ts";
import { createTurnSends } from "./turn-sends.ts";

const event = (fields: Record<string, unknown>) => ({ eventId: "e", provider: "fake", threadId: "t1", createdAt: "", ...fields }) as unknown as RuntimeEvent;
const said = (text: string) => event({ type: "item.completed", itemType: "assistant_text", text });
const newTurn = event({ type: "turn.started", turnId: "next" });

interface Chat { now: { busy: boolean; stopped: boolean }; went: string[] }
interface Chain { ended(): void; turnStarted(): void }

const depsOf = ({ now, went }: Chat) => ({
  held: () => now.stopped,
  busy: () => now.busy,
  carryOn: async (_bot: string, threadId: string) => { went.push(threadId); },
});

const chains: Array<[string, (chat: Chat) => Chain]> = [
  ["a cut-off answer", (chat) => {
    const guard = createCutOffContinue({ ...depsOf(chat), deliversUnseen: () => false, botOf: () => "b", carryOnSettled: () => {} });
    return {
      ended: () => [newTurn, said("Roofs: slate, tile,"), event({ type: "turn.completed", ok: true, stopReason: "max_tokens" })].forEach(guard.onEvent),
      turnStarted: () => guard.onEvent(newTurn),
    };
  }],
  ["an answer the person never got", (chat) => {
    const { held, busy } = depsOf(chat);
    const sends = createTurnSends({ publishUnreported: () => {}, interrupt: () => {}, backgroundRunning: () => false, log: () => {} });
    return {
      ended: () => sends.resumeOnce("t1", { held, busy, settled: () => {}, start: async () => { chat.went.push("t1"); } }),
      turnStarted: () => { sends.mark(newTurn); },
    };
  }],
  ["an unfinished checklist", (chat) => {
    let list: Checklist = startChecklist(null, { title: "Roofs", items: ["slate", "tile"] });
    const guard = createBatchContinue({ ...depsOf(chat), botOf: () => "b", read: () => list, line: () => {} });
    return {
      ended: () => {
        guard.onEvent(newTurn);
        list = tick(list, ["slate"], "done").list;
        guard.onEvent(event({ type: "turn.completed", ok: true, stopReason: "end_turn" }));
      },
      turnStarted: () => guard.onEvent(newTurn),
    };
  }],
  ["a restarted silent step", (chat) => {
    const { held, busy, carryOn } = depsOf(chat);
    const restart = createSilenceRestart({ carryOnHeld: held, busy, carryOn, oneOnOneBot: () => "b", enginePid: () => undefined, stop: async () => {}, refused: () => {}, log: () => {} });
    const turn: WatchedTurn = { threadId: "t1", botId: "b", startedAt: 0, lastEventAt: 0, waitingOnHuman: false, waitingOnComputer: false, runningToolTitles: new Map([["one", "Bash"]]), sentToolHeartbeat: true };
    return {
      ended: () => {
        restart.restartIfOneOnOne(turn, 300_000);
        restart.onEvent(event({ type: "turn.completed", ok: false, stopReason: "interrupted" }));
      },
      turnStarted: () => restart.onEvent(newTurn),
    };
  }],
  ["work that waited for an app the person reconnected", (chat) => {
    const resume = createReconnectResume({ ...depsOf(chat), botOf: () => "b", needing: () => [{ server: "notes", label: "Notes" }], line: () => {} });
    return {
      ended: () => {
        [newTurn, said("Notes needs reconnecting."), event({ type: "turn.completed", ok: true })].forEach(resume.onEvent);
        resume.reconnected("notes");
      },
      turnStarted: () => resume.onEvent(newTurn),
    };
  }],
];

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe.each(chains)("%s", (_name, chainIn) => {
  const settling = () => {
    const chat: Chat = { now: { busy: true, stopped: false }, went: [] }, chain = chainIn(chat);
    chain.ended();
    return { ...chat, chain };
  };

  it("goes on by itself once, however long its turn takes to settle", async () => {
    const { now, went } = settling();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(went).toEqual([]);
    now.busy = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(went).toEqual(["t1"]);
  });

  it("stays as it is after the person stopped it or another turn began", async () => {
    const stopped = settling(), other = settling();
    await vi.advanceTimersByTimeAsync(5_000);
    stopped.now.stopped = true;
    other.chain.turnStarted();
    stopped.now.busy = other.now.busy = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect([stopped.went, other.went]).toEqual([[], []]);
  });
});

it("goes on twice at most when every turn is cut off and never reaches the person", async () => {
  const now = { busy: false }, went: string[] = [];
  const goOn = (why: string) => async () => { now.busy = true; went.push(why); };
  const sends = createTurnSends({ publishUnreported: () => {}, interrupt: () => {}, backgroundRunning: () => false, log: () => {} });
  const guard = createCutOffContinue({ held: () => false, busy: () => now.busy, deliversUnseen: sends.deliversUnseen, botOf: () => "b", carryOn: goOn("cut off"), carryOnSettled: () => {} });
  for (let turn = 0; turn < 12 && went.length === turn; turn += 1) {
    const cutOff = event({ type: "turn.completed", ok: true, stopReason: "max_tokens" });
    [newTurn, said("Roofs: slate, tile,")].forEach((one) => { guard.onEvent(sends.mark(one)); });
    sends.privateText("t1", "Roofs: slate, tile,");
    if (sends.endedNeedingResume("t1", "fake")) sends.resumeOnce("t1", { held: () => false, busy: () => now.busy, settled: () => {}, start: goOn("unseen") });
    guard.onEvent(sends.mark(cutOff));
    now.busy = false;
    await vi.advanceTimersByTimeAsync(1_000);
  }
  expect(went.filter((why) => why === "cut off")).toHaveLength(2);
});
