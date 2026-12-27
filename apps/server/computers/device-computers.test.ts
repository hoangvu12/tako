import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { ComputerAnswer, ComputerMay } from "../../../packages/shared/computer-use.ts";
import { TAB_ADDRESSES_TOOL } from "../browser/open-browser/tab-addresses.ts";
import { CONTROL_WAIT_MS } from "../control-client.ts";
import type { ToolResult } from "./code-mode/script-tool.ts";
import { createDeviceComputers, type ComputerRefusal, type DeviceAnswer, type DeviceCall } from "./device-computers.ts";

const TURN = { botId: "miso", threadId: "chat", generation: "one" };
const done: ToolResult = { content: [{ type: "text", text: "done" }] };
const textOf = (result: ToolResult) => result.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");

afterEach(() => { vi.useRealTimers(); });

function studioPc(answers: ComputerAnswer[]) {
  const ran: DeviceCall[] = [];
  const told: unknown[] = [];
  const over: unknown[] = [];
  const troubles: string[] = [];
  let may: ComputerMay | "chat" = "ask";
  let refusal: ComputerRefusal | null = null;
  let cut: DeviceAnswer["cut"];
  let reachable = true;
  let callEnds: Promise<void> | undefined;
  let questions = 0;
  let answer: (said: ComputerAnswer) => void = () => {};
  const computers = createDeviceComputers({
    control: {
      call: async (_deviceId, call) => {
        if (!refusal && may === "ask") return { refused: "ask" };
        if (!refusal) ran.push(call);
        await callEnds;
        if (refusal) return { refused: refusal };
        return cut ? { ...done, cut } : done;
      },
      entry: async () => (may === "ask" || may === "never" ? may : null),
      allow: async (_deviceId, _botId, _chat, said) => {
        if (!reachable) throw new Error("Studio PC did not answer.");
        may = typeof said === "string" ? said : "chat";
      },
      picture: async () => "a picture",
      turnOver: (deviceId, turn) => { over.push([deviceId, turn]); },
    },
    nameOf: () => "Studio PC",
    bot: (id) => ({ id, name: "Miso", color: "#c4a1ff" }),
    ask: () => {
      questions += 1;
      const said = answers.shift();
      return said ? Promise.resolve(said) : new Promise((resolve) => { answer = resolve; });
    },
    changed: (_turn, using) => { told.push(using); },
    tellPerson: ({ threadId }, computer, trouble) => { troubles.push(`${threadId}: ${computer} ${trouble}`); },
  });
  computers.open(TURN, "pc");
  return {
    computers, ran, told, over, troubles,
    questions: () => questions,
    answer: (said: ComputerAnswer) => answer(said),
    set: (next: ComputerMay) => { may = next; },
    refuse: (next: ComputerRefusal | null) => { refusal = next; },
    cut: (next: DeviceAnswer["cut"]) => { cut = next; },
    goAway: () => { reachable = false; },
    holdCall: () => { let end = () => {}; callEnds = new Promise((resolve) => { end = resolve; }); return end; },
    use: (tool = "desktop_act") => computers.target(TURN)!.call(tool, { command: "click" }, new AbortController().signal),
  };
}

describe("a bot on one of the person's own computers", () => {
  it("asks before the first call, then runs that same call and asks no more", async () => {
    const pc = studioPc(["chat"]);
    expect(await pc.use()).toEqual(done);
    await pc.use();
    expect(pc.questions()).toBe(1);
    expect(pc.ran).toHaveLength(2);
    expect(pc.ran[0]).toMatchObject({ chat: "chat", turn: "one", bot: { id: "miso", name: "Miso" }, tool: "desktop_act", arguments: { command: "click" } });
  });

  it("runs nothing after a no, and doesn't ask again in this turn", async () => {
    const pc = studioPc(["deny"]);
    for (let i = 0; i < 2; i += 1) expect(await pc.use()).toMatchObject({ isError: true, endsScript: true });
    expect(pc.questions()).toBe(1);
    expect(pc.ran).toEqual([]);
  });

  it("asks again when the person takes a yes back during the turn", async () => {
    const pc = studioPc(["always", "deny"]);
    await pc.use();
    pc.set("ask");
    expect((await pc.use()).isError).toBe(true);
    expect(pc.questions()).toBe(2);
    expect(pc.ran).toHaveLength(1);
  });

  it("tells the bot to keep waiting while the question is open, and puts it once", async () => {
    vi.useFakeTimers();
    const pc = studioPc([]);
    const heard: string[] = [];
    void pc.use().then((result) => heard.push(textOf(result)));
    await vi.advanceTimersByTimeAsync(CONTROL_WAIT_MS);
    expect(heard).toEqual([expect.stringContaining("hasn't answered yet")]);
    const waiting = pc.use();
    pc.answer("chat");
    expect(await waiting).toEqual(done);
    expect(pc.questions()).toBe(1);
  });

  it("says why the computer can't be used", async () => {
    const pc = studioPc([]);
    pc.refuse({ stopped: "pressed" });
    expect(await pc.use()).toMatchObject({ isError: true, endsScript: true });
    expect(textOf(await pc.use())).toContain("The person stopped you on Studio PC");
    expect(pc.questions()).toBe(0);
  });

  it("tells the person each reason once in a turn, and again in the next", async () => {
    const pc = studioPc([]);
    for (const refusal of ["offline", "offline", "locked", "offline"] as const) {
      pc.refuse(refusal);
      await pc.use();
    }
    expect(pc.troubles).toEqual(["chat: Studio PC offline", "chat: Studio PC locked"]);
    pc.computers.close(TURN);
    pc.computers.open(TURN, "pc");
    await pc.use();
    expect(pc.troubles).toHaveLength(3);
  });

  it.each([
    ["stopped", { stopped: "pressed" }, { stopped: "pressed" }],
    ["interrupted", { stopped: "used" }, { stopped: "used" }],
    ["lost", "lost", "offline"],
    ["lost", "lost", { stopped: "asleep" }],
  ] as const)("tells the person once that a running call was cut off (%s), also when the bot tries again, and keeps that from the bot", async (trouble, cut, after) => {
    const pc = studioPc(["chat"]);
    pc.cut(cut);
    expect(await pc.use()).toEqual(done);
    pc.refuse(after);
    await pc.use();
    expect(pc.troubles).toEqual([`chat: Studio PC ${trouble}`]);
  });

  it("tells the person that their yes didn't reach the computer", async () => {
    const pc = studioPc(["always"]);
    pc.goAway();
    expect(textOf(await pc.use())).toBe("Studio PC did not answer. Nothing ran.");
    expect(pc.ran).toEqual([]);
    expect(pc.troubles).toEqual(["chat: Studio PC lost"]);
  });

  it("tells the person nothing about their own no", async () => {
    const pc = studioPc(["deny"]);
    await pc.use();
    pc.refuse("never");
    await pc.use();
    expect(pc.troubles).toEqual([]);
  });

  it.each(["during a call", "between two calls"])("no longer shows the bot there once the person stopped it %s", async (when) => {
    const pc = studioPc(["chat"]);
    await pc.use();
    if (when === "during a call") pc.cut({ stopped: "pressed" });
    else pc.refuse({ stopped: "pressed" });
    await pc.use();
    expect(pc.computers.inUse("chat")).toBeNull();
    expect(pc.told).toEqual([{ deviceId: "pc", name: "Studio PC", watch: "screen" }, null]);
  });

  it("still shows the bot there while the computer is offline, until the turn is over", async () => {
    const pc = studioPc(["chat"]);
    await pc.use("agent_browser_open");
    pc.refuse("offline");
    expect(textOf(await pc.use("agent_browser_click"))).toBe("Studio PC is offline, so nothing ran.");
    expect(pc.computers.inUse("chat")).toEqual({ deviceId: "pc", name: "Studio PC", watch: "tab" });
    pc.computers.close(TURN);
    expect(pc.told).toEqual([{ deviceId: "pc", name: "Studio PC", watch: "tab" }, null]);
  });

  it("doesn't show the bot on a computer that turns out to be offline at its first call", async () => {
    vi.useFakeTimers();
    const pc = studioPc([]);
    pc.refuse("offline");
    const end = pc.holdCall();
    const used = pc.use();
    await vi.advanceTimersByTimeAsync(5_000);
    end();
    await used;
    expect(pc.computers.inUse("chat")).toBeNull();
  });

  it("shows the bot's own tab until it uses an app, and nothing once the turn is over", async () => {
    const pc = studioPc(["chat"]);
    for (const tool of ["agent_browser_open", "agent_browser_click", "desktop_observe", "agent_browser_click"]) await pc.use(tool);
    expect(pc.computers.inUse("chat")).toEqual({ deviceId: "pc", name: "Studio PC", watch: "screen" });
    pc.computers.close({ ...TURN, generation: "older" });
    expect(pc.computers.target(TURN)).not.toBeNull();
    pc.computers.close(TURN);
    expect(pc.computers.target(TURN)).toBeNull();
    expect(pc.told).toEqual([{ deviceId: "pc", name: "Studio PC", watch: "tab" }, { deviceId: "pc", name: "Studio PC", watch: "screen" }, null]);
    expect(pc.over).toEqual([["pc", { chat: "chat", turn: "one", stopped: false }]]);
  });

  it("doesn't show the bot there while Tako only looks where its tabs are", async () => {
    const pc = studioPc(["chat"]);
    await pc.use(TAB_ADDRESSES_TOOL);
    expect(pc.computers.inUse("chat")).toBeNull();
  });

  it("shows the bot there while a long first call still runs, and never after its turn", async () => {
    vi.useFakeTimers();
    const pc = studioPc([]);
    pc.set("always");
    const end = pc.holdCall();
    const used = pc.use();
    await vi.advanceTimersByTimeAsync(500);
    expect(pc.computers.inUse("chat")).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(pc.computers.inUse("chat")).toEqual({ deviceId: "pc", name: "Studio PC", watch: "screen" });
    pc.computers.close(TURN);
    end();
    await used;
    expect(pc.told.at(-1)).toBeNull();
  });

  it("has nothing to show once the bot closed its tabs there, but still knows where it worked", async () => {
    const pc = studioPc(["chat"]);
    expect(pc.computers.usedIn(TURN)).toBeNull();
    for (const close of ["agent_browser_close", "restart_browser"]) {
      await pc.use("agent_browser_open");
      expect(pc.computers.inUse("chat")).toEqual({ deviceId: "pc", name: "Studio PC", watch: "tab" });
      await pc.use(close);
      expect([pc.computers.inUse("chat"), pc.told.at(-1)]).toEqual([null, null]);
      expect(pc.computers.usedIn(TURN)).toBe("pc");
    }
    pc.computers.close(TURN);
    expect(pc.computers.usedIn(TURN)).toBeNull();
  });

  it("still shows the screen of a bot that closes its tabs and works in apps there too", async () => {
    const pc = studioPc(["chat"]);
    for (const tool of ["agent_browser_open", "desktop_act", "agent_browser_close"]) await pc.use(tool);
    expect(pc.computers.inUse("chat")).toEqual({ deviceId: "pc", name: "Studio PC", watch: "screen" });
  });

  it("has nothing to show once a view finds the tab closed, unless a call there may still open it", async () => {
    const pc = studioPc(["chat"]);
    await pc.use("agent_browser_open");
    const end = pc.holdCall();
    const opening = pc.use("agent_browser_open");
    expect(pc.computers.tabGone("chat")).toBe(false);
    expect(pc.computers.inUse("chat")).toEqual({ deviceId: "pc", name: "Studio PC", watch: "tab" });
    end();
    await opening;
    expect(pc.computers.tabGone("chat")).toBe(true);
    expect([pc.computers.inUse("chat"), pc.told.at(-1)]).toEqual([null, null]);
  });

  it("has a picture for the card while the bot works there, and none once it was stopped", async () => {
    const pc = studioPc(["chat"]);
    expect(await pc.computers.picture("chat")).toBeNull();
    await pc.use();
    expect(await pc.computers.picture("chat")).toBe("a picture");
    pc.computers.turnCutOff("chat");
    expect(await pc.computers.picture("chat")).toBeNull();
  });

  it("tells the computer that a turn was cut off, not that the one after it was", async () => {
    const pc = studioPc(["chat"]);
    await pc.use();
    pc.computers.turnCutOff("chat");
    pc.computers.close(TURN);
    const next = { ...TURN, generation: "two" };
    pc.computers.open(next, "pc");
    pc.computers.close(next);
    expect(pc.over).toEqual([["pc", { chat: "chat", turn: "one", stopped: true }], ["pc", { chat: "chat", turn: "two", stopped: false }]]);
  });
});
