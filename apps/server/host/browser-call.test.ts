import { describe, expect, it } from "vite-plus/test";

import { createVirtualComputers } from "../computers/virtual/virtual-computers.ts";
import { TurnResources, type TurnOwner } from "../turn-resources.ts";
import { createBrowserLoops } from "./browser-loops.ts";
import { createBrowserCall, type BrowserCallDeps, type BrowserTurn } from "./browser-call.ts";
import { browserBusyText, createBrowserSeats } from "./browser-seats.ts";

const SESSION = "bot-1";
const WAIT_MS = 20;
const turnIn = (threadId: string): BrowserTurn => ({ botId: "bot", threadId, generation: `turn in ${threadId}`, depth: 0, browserSession: SESSION });
const OPEN = { method: "tools/call", params: { name: "agent_browser_open", arguments: { url: "https://example.com" } } };

function browserCalls() {
  const computers = createVirtualComputers({ budgetMs: WAIT_MS });
  const resources = new TurnResources();
  const claim = (owner: TurnOwner, resource: string) => resources.claim(resource, owner);
  const seats = createBrowserSeats({
    resources, claim, active: () => true, working: () => false, holderOf: () => ({}), language: () => undefined,
    row() {}, waitStarted() {}, waitEnded() {}, callWaitMs: WAIT_MS, actWithinMs: 1_000_000,
  });
  const attachedFor: string[] = [];
  const deps: Partial<BrowserCallDeps<BrowserTurn>> = {
    cfg: {} as BrowserCallDeps<BrowserTurn>["cfg"],
    store: { bot: () => ({ id: "bot", memoryEnabled: false }) as ReturnType<BrowserCallDeps<BrowserTurn>["store"]["bot"]> },
    withSecrets: async (_turn, frame) => frame,
    requireActive() {},
    device: () => null,
    onVirtualComputer: (turn) => computers.target(turn) !== null,
    wakeOrSayWhyNot: computers.wakeOrSayWhyNot,
    computerCallGate: async () => ({ held: true, helpOpen: false, blockedReason: "This turn could not claim the computer. Do not retry computer work in this turn." }),
    browserSeats: seats,
    browserLoops: createBrowserLoops({ stop() {} }),
    browserIntegration: async (_bot, _profile, turn) => { attachedFor.push(turn!.threadId); return null; },
  };
  return { computers, seats, attachedFor, call: createBrowserCall(deps as BrowserCallDeps<BrowserTurn>) };
}

describe("a call of the browser's tools", () => {
  it("says that the computer still starts, and leaves the turn its next try", async () => {
    const { computers, call } = browserCalls();
    computers.open(turnIn("chat"), { awake: () => null, wake: () => new Promise(() => {}), pointed() {} });
    expect(await call(turnIn("chat"), OPEN, new AbortController().signal)).toEqual({
      content: [{ type: "text", text: "The computer is still starting. Call the tool again in a moment; nothing ran yet." }], isError: true, endsScript: true,
    });
  });

  it("leaves the browser where it is while another conversation uses it", async () => {
    const { seats, attachedFor, call } = browserCalls();
    await seats.take(turnIn("one chat"), SESSION);
    expect(await call(turnIn("another chat"), OPEN, new AbortController().signal)).toEqual({ content: [{ type: "text", text: browserBusyText(WAIT_MS) }], isError: true });
    expect(attachedFor).toEqual([]);
  });
});
