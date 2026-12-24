import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { removeTempDir } from "../../testing/cleanup.ts";
import { soon } from "../../testing/scripted-bots.ts";
import type { ToolResult } from "../code-mode/script-tool.ts";
import type { BotPointer } from "./bot-pointer.ts";
import { createVirtualComputers, type AwakeComputer } from "./virtual-computers.ts";

const FAKE = fileURLToPath(new URL("../../testing/fake-agent-desktop.ts", import.meta.url));
const ONE = { threadId: "chat", generation: "one" };
const TWO = { threadId: "chat", generation: "two" };
const DONE = '{"ok":true,"data":{}}';
const textOf = ({ content }: ToolResult) => content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");

const homes: string[] = [];
afterEach(async () => { await Promise.all(homes.splice(0).map((home) => removeTempDir(home))); });

function cloudComputer(options: { budgetMs?: number } = {}) {
  const home = mkdtempSync(join(tmpdir(), "dusk-virtual-"));
  homes.push(home);
  const computers = createVirtualComputers(options);
  const pointers: BotPointer[] = [];
  const wakes: { woken(): void; failed(why: string): void }[] = [];
  let awake: AwakeComputer | null = null;
  const desktop: AwakeComputer = { id: "box started at noon", program: {
    command: process.execPath, args: [FAKE], env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home }, realMouse: "always", sessionName: "tako", forget() {},
  } };
  const asked = (): string[] => {
    const file = join(home, ".agent-desktop", "asked.jsonl");
    const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
    return lines.map(({ tool, cancelled }) => tool ?? `cancelled ${cancelled}`);
  };
  const open = (turn: typeof ONE) => computers.open(turn, {
    awake: () => awake,
    wake: () => new Promise((resolve, reject) => wakes.push({ woken: () => { awake = desktop; resolve(desktop); }, failed: (why) => reject(new Error(why)) })),
    pointed: (pointer) => { pointers.push(pointer); },
  });
  const act = (args: Record<string, unknown>, { turn = ONE, signal = new AbortController().signal } = {}) => computers.target(turn)!.call("desktop_act", args, signal);
  open(ONE);
  return { computers, open, act, asked, wakes, pointers };
}
const CLICK = { command: "click", ref_id: "@s1:e1" };

describe("a bot's own computer", () => {
  it("wakes once for all calls that need it, and keeps its session for the next turn", async () => {
    const { computers, open, act, asked, wakes } = cloudComputer();
    expect(computers.asleep(ONE)).toBe(true);
    const calls = [act(CLICK), act({ command: "press", combo: "tab" })];
    await soon(() => wakes.length).toEqual(1);
    expect(asked()).toEqual([]);
    wakes[0]!.woken();
    expect((await Promise.all(calls)).map(textOf)).toEqual([DONE, DONE]);

    computers.close(ONE);
    expect(computers.target(ONE)).toBeNull();
    open(TWO);
    expect(computers.asleep(TWO)).toBe(false);
    expect(textOf(await act({ command: "hover", ref_id: "@s1:e1" }, { turn: TWO }))).toBe(DONE);
    expect(wakes).toHaveLength(1);
    expect(asked().filter((tool) => tool === "desktop_session_start")).toHaveLength(1);
  });

  it("runs nothing of a call cancelled during the wake, and stops there what a cancelled call had begun", async () => {
    const { computers, act, asked, wakes } = cloudComputer();
    const early = new AbortController(), late = new AbortController();
    const first = act(CLICK, { signal: early.signal });
    await soon(() => wakes.length).toEqual(1);
    early.abort();
    expect(textOf(await first)).toBe("Stopped before it began. Nothing happened.");
    wakes[0]!.woken();

    const second = computers.target(ONE)!.call("desktop_observe", { command: "wait" }, late.signal);
    await soon(asked).toEqual(["desktop_session_start", "desktop_wait"]);
    late.abort();
    expect(textOf(await second)).toMatch(/^Stopped\. Part of it may have happened/);
    await soon(() => asked().at(-1)).toEqual("cancelled desktop_wait");
  });

  it("runs nothing of a turn that ended while the computer woke", async () => {
    const { computers, act, asked, wakes } = cloudComputer();
    const call = act(CLICK);
    await soon(() => wakes.length).toEqual(1);
    computers.close(ONE);
    wakes[0]!.woken();
    expect(textOf(await call)).toBe("This turn ended before the computer was ready, so nothing ran.");
    expect(asked()).toEqual([]);
  });

  it("says why it could not be started, and starts it again at the next call", async () => {
    const { act, wakes } = cloudComputer();
    const call = act(CLICK);
    await soon(() => wakes.length).toEqual(1);
    wakes[0]!.failed("no space left on device");
    expect(textOf(await call)).toMatch(/^The computer could not be started: .*no space left on device/);
    const again = act(CLICK);
    await soon(() => wakes.length).toEqual(2);
    wakes[1]!.woken();
    expect(textOf(await again)).toBe(DONE);
  });

  it("answers in time while a slow computer still starts, and the next call goes on with that start", async () => {
    const { act, wakes } = cloudComputer({ budgetMs: 50 });
    expect(textOf(await act(CLICK))).toBe("The computer is still starting. Call the tool again in a moment; nothing ran yet.");
    wakes[0]!.woken();
    expect(textOf(await act(CLICK))).toBe(DONE);
    expect(wakes).toHaveLength(1);
  });

  it("shows whoever watches where the bot clicked", async () => {
    const { act, wakes, pointers } = cloudComputer();
    const call = act(CLICK);
    await soon(() => wakes.length).toEqual(1);
    wakes[0]!.woken();
    await call;
    await soon(() => pointers).toEqual([{ x: 120, y: 210, phase: "click" }]);
  });

  it("doesn't wake for a command bots don't have", async () => {
    const { act, wakes } = cloudComputer();
    expect(textOf(await act({ command: "batch" }))).toMatch(/^desktop_act has no command "batch"/);
    expect(wakes).toEqual([]);
  });
});
