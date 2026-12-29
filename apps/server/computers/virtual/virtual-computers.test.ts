import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { ComputerInUse } from "../../../../packages/shared/computer-use.ts";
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
  const home = mkdtempSync(join(tmpdir(), "tako-virtual-"));
  homes.push(home);
  const computers = createVirtualComputers(options);
  const pointers: BotPointer[] = [];
  const shown: (ComputerInUse | null)[] = [];
  const wakes: { woken(): void; failed(why: string): void }[] = [];
  let awake: AwakeComputer | null = null;
  const desktop = (entry = FAKE): AwakeComputer => ({ runId: "box started at noon", program: {
    command: process.execPath, args: [entry], env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home }, realMouse: "always", sessionName: "tako", forget() {},
  } });
  const requests = (): { tool?: string; arguments?: object; cancelled?: string }[] => {
    const file = join(home, ".agent-desktop", "asked.jsonl");
    return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  };
  const asked = () => requests().map(({ tool, cancelled }) => tool ?? `cancelled ${cancelled}`);
  const open = (turn: typeof ONE) => computers.open(turn, {
    host: "box", name: "Cloudy", shows: (using) => { shown.push(using); },
    awake: () => awake,
    wake: () => new Promise((resolve, reject) => wakes.push({ woken: () => { awake = desktop(); resolve(awake); }, failed: (why) => reject(new Error(why)) })),
    pointed: (pointer) => { pointers.push(pointer); },
  });
  const act = (args: Record<string, unknown>, { turn = ONE, signal = new AbortController().signal } = {}) => computers.target(turn)!.call("desktop_act", args, signal);
  open(ONE);
  const loggedIn = (name: string) => {
    const entry = join(home, `${name}.mts`);
    copyFileSync(FAKE, entry);
    awake = desktop(entry);
    return { gone: () => rmSync(entry) };
  };
  return { computers, open, act, requests, asked, wakes, pointers, shown, loggedIn };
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

  it("goes on in a kept session with the login of the turn that calls", async () => {
    const { computers, open, act, loggedIn } = cloudComputer();
    const first = loggedIn("first");
    expect(textOf(await act(CLICK))).toBe(DONE);
    computers.close(ONE);
    first.gone();
    loggedIn("second");
    open(TWO);
    expect(textOf(await act({ command: "click", ref_id: "@page:e1" }, { turn: TWO }))).toBe(DONE);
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

  it("answers in time while a slow computer still starts, and the next call waits for that same start", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const { act, wakes } = cloudComputer({ budgetMs: 1_000 });
      const first = act(CLICK);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(textOf(await first)).toBe("The computer is still starting. Call the tool again in a moment; nothing ran yet.");
      const next = act(CLICK);
      await vi.advanceTimersByTimeAsync(999);
      vi.useRealTimers();
      wakes[0]!.woken();
      expect(textOf(await next)).toBe(DONE);
      expect(wakes).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clicks in a web page, where the mouse is refused, and never calls a click undone that may have happened", async () => {
    const { act, wakes } = cloudComputer();
    const call = act({ command: "click", ref_id: "@page:e1" });
    await soon(() => wakes.length).toEqual(1);
    wakes[0]!.woken();
    expect(textOf(await call)).toBe(DONE);

    const [unanswered] = (await act({ command: "click", ref_id: "@page:e2" })).content;
    expect(JSON.parse(unanswered!.type === "text" ? unanswered!.text : "").error.disposition.delivery).toBe("delivery_uncertain");
  });

  it("types a message of several lines as one draft, since Return would send it line by line", async () => {
    const { act, requests, wakes } = cloudComputer();
    const keyboard = () => requests().filter(({ tool }) => /_(focus|press|type)$/.test(tool!)).map(({ tool, arguments: args }) => [tool, args]);
    const field = { ref_id: "@s1:e1" };
    const lineBreak = ["desktop_press", { combo: "shift+return" }];
    const call = act({ command: "type", ...field, text: "Hello,\n\nsee you soon.\n" });
    await soon(() => wakes.length).toEqual(1);
    wakes[0]!.woken();
    expect(textOf(await call)).toBe(DONE);
    const letter = [["desktop_type", { ...field, text: "Hello," }], lineBreak, lineBreak, ["desktop_type", { ...field, text: "see you soon.\n" }]];
    expect(keyboard()).toEqual(letter);

    await act({ command: "type", ...field, text: "\nP.S." });
    expect(keyboard()).toEqual([...letter, ["desktop_focus", field], lineBreak, ["desktop_type", { ...field, text: "P.S." }]]);
  });

  it("shows whoever watches where the bot clicked", async () => {
    const { act, wakes, pointers } = cloudComputer();
    const call = act(CLICK);
    await soon(() => wakes.length).toEqual(1);
    wakes[0]!.woken();
    await call;
    await soon(() => pointers).toEqual([{ x: 120, y: 210, phase: "click" }]);
  });

  it("shows the bot's own page while it browses there, the whole screen once it uses more, and nothing after its turn", async () => {
    const { computers, act, wakes, shown } = cloudComputer();
    const browse = () => computers.showing(ONE, "agent_browser_open", async () => "opened");
    const first = act(CLICK);
    await soon(() => wakes.length).toEqual(1);
    wakes[0]!.woken();
    await first;
    computers.leave(ONE);
    await browse();
    expect(computers.inUse("chat")).toEqual({ using: { deviceId: null, name: "Cloudy", watch: "tab" }, owner: ONE });
    await act(CLICK);
    await browse();
    expect(computers.inUse("chat")?.using.watch).toBe("screen");
    computers.close(ONE);
    expect(computers.inUse("chat")).toBeNull();
    expect(shown.map((using) => using?.watch ?? null)).toEqual(["screen", null, "tab", "screen", null]);
  });

  it("shows nothing of a call that ends after the bot went to another computer", async () => {
    const { computers, act, wakes, shown } = cloudComputer();
    const first = act(CLICK);
    await soon(() => wakes.length).toEqual(1);
    wakes[0]!.woken();
    await first;
    let ends!: () => void;
    const late = computers.showing(ONE, "agent_browser_open", () => new Promise<void>((resolve) => { ends = resolve; }));
    computers.leave(ONE);
    ends();
    await late;
    expect(computers.inUse("chat")).toBeNull();
    expect(shown.at(-1)).toBeNull();
  });

  it("shows the bot's page from its first try on, also while the computer can't be reached", async () => {
    const { computers } = cloudComputer();
    await expect(computers.showing(ONE, "agent_browser_open", async () => { throw new Error("no answer"); })).rejects.toThrow("no answer");
    expect(computers.inUse("chat")?.using.watch).toBe("tab");
  });

  it("doesn't wake for a command bots don't have", async () => {
    const { act, wakes } = cloudComputer();
    expect(textOf(await act({ command: "batch" }))).toMatch(/^desktop_act has no command "batch"/);
    expect(wakes).toEqual([]);
  });
});
