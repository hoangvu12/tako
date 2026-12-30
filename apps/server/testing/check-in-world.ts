import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, vi } from "vite-plus/test";

import type { CheckInLook, CheckInView, LooksPerDay } from "../../../packages/shared/check-in.ts";
import { startFakeApps } from "./fake-apps.ts";
import { FakeGoogle } from "./fake-google.ts";
import { MOVED_CLOCK, movedClock } from "./moved-clock.ts";
import { launchRestartableServer } from "./restartable-server.ts";

export const HOUR = 3_600_000, DAY = 24 * HOUR;
function zoneWhereItIs(hour: number): string {
  const offset = (hour - new Date().getUTCHours() + 24) % 24;
  return `Etc/GMT${offset > 14 ? `+${24 - offset}` : `-${offset}`}`;
}

type Call = Record<string, unknown>;
export const own = (name: string, input: Record<string, unknown>): Call => ({ name, server: "agents", input });
export const tell = (text: string, about: string, more = {}): Call => own("check_in_message", { text, about, ...more });
export const app = (id: string, action: string, input: Record<string, unknown>): Call => ({ name: "run_app_action", server: "apps", input: { app: id, action, input } });
export const HOLD: Call = { name: "Read", input: {}, hold: "idle" };
const handIn = (more: { report: string } | { quietBecause: string }) => own("check_in_hand_in", {
  asked: ["What changed since this morning?"], found: ["report" in more ? "Ada needs the numbers" : "Nothing that matters"],
  note: { found: "Ada waits for the Q3 numbers", checked: "Gmail and the chats, until now", goOn: "See whether the sheet is ready" }, ...more,
});
const during = (part: string, calls: Call[]): Call[] => calls.map((call) => ({ ...call, for: part }));

const BACKGROUND_WORK_STARTS_WITHIN_MS = 3_000, SEES_ITS_TURN_ENDED_EVERY_MS = 2_000, MOVES_PER_LOOK = 5, LOOK_ENDS_WITHIN_MS = 30_000;

export async function startCheckInWorld({ hour = 10, env = {}, isClockMoved = false }: { hour?: number; env?: Record<string, string>; isClockMoved?: boolean } = {}) {
  const zone = zoneWhereItIs(hour);
  const scratch = mkdtempSync(join(tmpdir(), "check-in-"));
  const callsFile = join(scratch, "calls.json"), dump = join(scratch, "dump.json"), release = join(scratch, "release"), prompts = join(scratch, "prompts.jsonl"), reviews = join(scratch, "reviews.json"), reviewed = join(scratch, "reviewed.jsonl");
  writeFileSync(callsFile, "[]");
  writeFileSync(reviews, "{}");
  writeFileSync(prompts, "");
  const google = new FakeGoogle(), apps = await startFakeApps();
  apps.answer = (call) => (call.action === "custom_api_call" ? google.answer(call) : { ok: true });
  const server = await launchRestartableServer({ env: {
    TZ: zone, ...(isClockMoved ? MOVED_CLOCK : { TAKO_QUIET_CHAT_MS: "3000" }), FAKE_CLAUDE_VERSION: "2.1.296", TAKO_APP_CATALOG_DIR: apps.catalogDir, FAKE_CLAUDE_TOOL_CALLS_FILE: callsFile, FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_PROMPTS: prompts, FAKE_CLAUDE_TEXT_ROUTES: reviews, FAKE_CLAUDE_TEXT_LOG: reviewed, ...env,
  } });

  const clock = movedClock(server.dataDir);

  async function api(method: string, path: string, body?: unknown, status = 200): Promise<any> {
    const response = await fetch(`${server.url}${path}`, {
      method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json();
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    return value;
  }
  const tako = (await api("GET", "/api/bots")).bots.find((bot: any) => bot.defaultBot);
  const main = { id: tako.id as string, threadId: (tako.mainThreadId ?? tako.threadId) as string };
  const made = (await api("POST", "/api/bots", { name: "Planner" }, 201)).bot;
  const planner = { id: made.id as string, threadId: made.threadId as string };

  const view = (): Promise<CheckInView> => api("GET", "/api/check-in");
  const messages = async (threadId: string): Promise<any[]> => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).messages;
  const said = async (): Promise<string[]> => (await messages(main.threadId)).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text);
  const threadsOfMain = async (): Promise<string[]> => (await api("GET", "/api/bots?messages=0")).bots.find((bot: any) => bot.id === main.id).tasks.map((task: any) => task.threadId);
  const stateFile = () => join(server.dataDir, "check-in.json");
  const saved = () => JSON.parse(readFileSync(stateFile(), "utf8"));

  async function restart(change: (state: any) => void = () => {}): Promise<number> {
    await server.stop();
    const state = saved();
    state.slotsHandledUntil = clock.now() - 4 * HOUR;
    change(state);
    writeFileSync(stateFile(), JSON.stringify(state));
    await server.start();
    const startedAt = clock.now();
    if (isClockMoved) await clock.moveOn(BACKGROUND_WORK_STARTS_WITHIN_MS);
    return startedAt;
  }
  const isAtWork = async (): Promise<boolean> => (await api("GET", "/api/bots?messages=0")).bots.some((bot: any) => bot.busy);
  async function lookEnds(startedAt: number, hasEnded: () => Promise<boolean>): Promise<void> {
    let movesLeft = isClockMoved ? MOVES_PER_LOOK : 0;
    const check = async () => {
      if (movesLeft && !(await hasEnded()) && !(await isAtWork())) {
        movesLeft -= 1;
        await clock.moveOn(SEES_ITS_TURN_ENDED_EVERY_MS);
      }
      expect(await hasEnded()).toBe(true);
    };
    await (isClockMoved ? clock.happensBy(startedAt, LOOK_ENDS_WITHIN_MS, check) : vi.waitFor(check, { timeout: LOOK_ENDS_WITHIN_MS }));
  }
  async function nextLook(change?: (state: any) => void): Promise<CheckInLook> {
    const before = (await view()).looks[0]?.id;
    await lookEnds(await restart(change), async () => (await view()).looks[0]?.id !== before);
    return (await view()).looks[0]!;
  }
  async function write(bot: { id: string; threadId: string }, text: string): Promise<void> {
    const replies = async () => (await messages(bot.threadId)).filter((message) => message.role === "bot" && message.kind === "text").length;
    const before = await replies();
    await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text }, 202);
    await vi.waitFor(async () => {
      expect(await replies()).toBeGreaterThan(before);
      if (isClockMoved) expect(await isAtWork()).toBe(false);
    }, { timeout: 30_000 });
  }
  async function switchOn(looksPerDay: LooksPerDay = 3): Promise<void> {
    expect(await api("PATCH", "/api/check-in", { enabled: true, looksPerDay })).toEqual({ enabled: true, looksPerDay });
    await vi.waitFor(() => { expect(saved().startingPointsKnown).toBe(true); }, { timeout: 10_000 });
  }
  function inALook({ helper = [], report, mainBot = [] }: { helper?: Call[]; report?: string; mainBot?: Call[] } = {}): void {
    const end = handIn(report ? { report } : { quietBecause: "Nothing new" });
    writeFileSync(callsFile, JSON.stringify([...during("the helper's part", [...helper, end]), ...during("a report from your check-in", mainBot)]));
  }
  inALook();

  return {
    zone, server, clock, apps, google, main, planner, callsFile, dump, release, prompts, reviews, reviewed,
    api, view, messages, said, threadsOfMain, saved, restart, nextLook, write, switchOn, inALook,
    promptsTo: (part: string): string[] => readFileSync(prompts, "utf8").split("\n").filter((line) => line.includes(part)),
    async close(): Promise<void> {
      await server.close();
      await apps.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

export type CheckInWorld = Awaited<ReturnType<typeof startCheckInWorld>>;
