import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { buffer } from "node:stream/consumers";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { READ_ONLY_STEP } from "../ask-first.ts";
import { gatedAgentRpc } from "../browser/gated-calls.ts";
import type { RunOnComputer } from "../computers/virtual/page-uploads.ts";
import { createVirtualComputers } from "../computers/virtual/virtual-computers.ts";
import { createBlockedSteps } from "../permissions/blocked-steps.ts";
import { createDecide } from "../permissions/decide.ts";
import { createStepGate } from "../permissions/step-gate.ts";
import { browserStep } from "../permissions/steps.ts";
import { purchaseGate } from "../purchase-gate.ts";
import { TurnResources, type TurnOwner } from "../turn-resources.ts";
import { createBrowserLoops } from "./browser-loops.ts";
import { createBrowserCall, type BrowserCallDeps, type BrowserTurn } from "./browser-call.ts";
import { browserBusyText, createBrowserSeats } from "./browser-seats.ts";

const SESSION = "bot-1";
const WAIT_MS = 20;
const turnIn = (threadId: string): BrowserTurn => ({ botId: "bot", threadId, generation: `turn in ${threadId}`, depth: 0, browserSession: SESSION });
const OPEN = { method: "tools/call", params: { name: "agent_browser_open", arguments: { url: "https://example.com" } } };

function browserCalls(more: Partial<BrowserCallDeps<BrowserTurn>> = {}) {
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
    modeOf: () => "full",
    nobodyWatches: () => false,
    device: () => null,
    whyNoBrowser: () => null,
    onVirtualComputer: (turn) => computers.target(turn) !== null, showingOnVirtual: computers.showing,
    wakeOrSayWhyNot: computers.wakeOrSayWhyNot,
    computerCallGate: async () => ({ held: true, helpOpen: false, blockedReason: "This turn could not claim the computer. Do not retry computer work in this turn." }),
    browserSeats: seats,
    browserLoops: createBrowserLoops({ stop() {} }),
    browserIntegration: async (_bot, _profile, turn) => { attachedFor.push(turn!.threadId); return null; },
    ...more,
  };
  return { computers, seats, attachedFor, call: createBrowserCall(deps as BrowserCallDeps<BrowserTurn>) };
}

describe("a call of the browser's tools", () => {
  it("runs nothing while the bot has no browser and picked no computer", async () => {
    const nowhere = browserCalls({ whyNoBrowser: () => "No computer is picked." });
    expect(await nowhere.call(turnIn("chat"), OPEN, new AbortController().signal)).toEqual({ content: [{ type: "text", text: "No computer is picked." }], isError: true, endsScript: true });
  });

  it("are listed while the bot has no browser and picked no computer, so it has them once it picks one", async () => {
    const tools = [{ name: "agent_browser_open" }];
    const { call } = browserCalls({
      whyNoBrowser: () => "No computer is picked.",
      browserIntegration: async (_bot, _profile, _turn, { listOnly } = {}) => listOnly ? { profile: "", session: SESSION, spec: { command: "", args: [], env: {} }, integration: { command: "", args: [], env: {} } } : null,
      browserToolCall: async () => ({ tools }),
    });
    expect(await call(turnIn("chat"), { method: "tools/list" }, new AbortController().signal)).toEqual({ tools });
  });

  it("says that the computer still starts, and leaves the turn its next try", async () => {
    const { computers, call } = browserCalls();
    computers.open(turnIn("chat"), { host: "box", name: "Cloudy", shows() {}, awake: () => null, wake: () => new Promise(() => {}), pointed() {} });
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

describe("a press in the browser", () => {
  const SNAPSHOT = '- button "Send" [ref=e1]\n- button "Pay now" [ref=e2]\n- button "Menu" [ref=e3]';
  const YES = Promise.resolve(null);

  function pageAt(address: string, answer: Promise<string | null>, more: Partial<BrowserCallDeps<BrowserTurn>> = {}) {
    const session = randomUUID(), reached: string[] = [], asked: { kind: string; button?: string; page: string }[] = [];
    const { call } = browserCalls({
      store: { bot: () => ({ id: "bot", memoryEnabled: false }) as ReturnType<BrowserCallDeps<BrowserTurn>["store"]["bot"]> },
      modeOf: () => "auto",
      stopped: async (_turn, { kind, button, page }) => { asked.push({ kind, button, page }); return answer; },
      browserIntegration: async () => ({ profile: "", session, spec: { command: "", args: [], env: {} }, integration: { command: "", args: [], env: {} } }),
      browserToolCall: gatedAgentRpc({ agentRpc: async (_session, _spec, _method, params) => {
        const { name, arguments: args } = params as { name: string; arguments: { ref?: string; do?: string } };
        if (!["agent_browser_get_url", "agent_browser_eval"].includes(name) && args.do !== "words") reached.push(`${name.replace("agent_browser_", "")}${args.ref ? ` ${args.ref}` : ""}`);
        if (args.ref === "e2" && reached.filter((step) => step === "click e2").length === 1) return { content: [{ type: "text", text: "Element not found." }], isError: true };
        return { content: [{ type: "text", text: name === "agent_browser_snapshot" ? SNAPSHOT : name === "agent_browser_get_url" ? address : args.do === "words" ? "" : "done" }] };
      } }),
      browserChat: { used() {}, screenshot() {} } as unknown as BrowserCallDeps<BrowserTurn>["browserChat"],
      noteVpsTurnActivity() {},
      liveTurn: () => null,
      ...more,
    });
    const use = async (tool: string, args: object = {}, isOneOfSeveral = false) => {
      const answered = await call({ ...turnIn(session), browserSession: session }, { method: "tools/call", isOneOfSeveral, params: { name: tool === "restart_browser" ? tool : `agent_browser_${tool}`, arguments: { ...args } } }, new AbortController().signal);
      return (answered as { content: { text: string }[] }).content[0]!.text;
    };
    return { session, reached, asked, use };
  }

  it("asks before a button that sends, not before looking, scrolling or a menu", async () => {
    const { use, asked, reached } = pageAt("https://mail.example/inbox", YES);
    for (const [tool, args] of [["snapshot", {}], ["scroll", {}], ["click", { ref: "e3" }]] as const) await use(tool, args);
    expect(asked).toEqual([]);
    expect(await use("click", { ref: "e1" })).toBe("done");
    expect(asked).toEqual([{ kind: "browser-commit", button: "Send", page: "https://mail.example/inbox" }]);
    expect(reached).toEqual(["snapshot", "scroll", "click e3", "click e1"]);
  });

  it("tells the bot why it was stopped, and presses nothing", async () => {
    const { use, reached } = pageAt("https://mail.example/inbox", Promise.resolve("The person said no."));
    await use("snapshot");
    expect(await use("click", { ref: "e1" })).toBe("The person said no.");
    expect(reached).toEqual(["snapshot"]);
  });

  it("pays only after the person's yes to the purchase, which one press that works uses up", async () => {
    const { session, use, asked } = pageAt("https://shop.example/checkout", Promise.resolve("Show the order first."));
    await use("snapshot");
    expect(await use("click", { ref: "e2" })).toBe("Show the order first.");
    expect(asked).toEqual([{ kind: "buy", button: "Pay now", page: "https://shop.example/checkout" }]);
    purchaseGate.grant(session, "$45.00");
    expect([await use("click", { ref: "e2" }), await use("click", { ref: "e2" }), await use("click", { ref: "e2" })]).toEqual(["Element not found.", "done", "Show the order first."]);
  });

  it("is refused to a Read-only bot, as is typing, ticking, picking and any other step that doesn't only look", async () => {
    const { decide } = createDecide({
      reviewer: () => null, around: () => ({ conversation: [], startedBy: "person", readOutsideTextSincePersonWrote: false }), rows: () => [], wordsInOtherChats: () => [],
      rules: () => ({ askFirst: [], neverAsk: [] }), modeNow: () => "read-only", allowedBeforehand: () => undefined, language: () => undefined, log() {}, scriptYeses: { of: () => new Set<string>(), keepOnly: () => {} }, blocks: createBlockedSteps(), folder: () => "/work",
    });
    const gate = createStepGate({ decide, showCard: async () => "allow" });
    const { session, use, reached } = pageAt("https://shop.example/office", YES, {
      modeOf: () => "read-only",
      stopped: (_turn, sorted, { name, args }, signal) => gate({ bot: { id: "bot", name: "Basil" }, threadId: "chat", mode: "read-only" }, browserStep(sorted, name, args, undefined), { signal }),
    });
    const looks = [
      ["open", { url: "https://shop.example/office" }], ["open", { url: "shop.example:8080/office" }], ["tab_new", { url: "http://localhost:3000" }], ["tab_list", {}], ["tab_switch", { tab: "t1" }], ["back", {}], ["forward", {}], ["reload", {}],
      ["snapshot", {}], ["read", {}], ["screenshot", {}], ["scroll", { direction: "down" }], ["wait_for_text", { text: "Orders" }], ["restart_browser", {}],
      ["batch", { steps: [{ do: "open", url: "https://shop.example/office" }, { do: "scroll" }, { do: "read" }] }],
    ] as const;
    for (const [tool, args] of looks) await use(tool, args);
    const looked = looks.map(([tool]) => tool);
    expect(reached).toEqual(looked);
    purchaseGate.grant(session, "$45.00");
    for (const [tool, args] of [
      ["click", { ref: "e1" }], ["click", { ref: "e2" }], ["click", { ref: "e3" }], ["click", { x: 1, y: 5 }], ["fill", { ref: "e4", text: "closed" }], ["type", { ref: "e4", text: "closed" }], ["press", { key: "Tab" }], ["press", { key: "Space" }],
      ["check", { selector: "#alarm" }], ["uncheck", { selector: "#alarm" }], ["select", { selector: "#status", values: ["Closed"] }], ["upload", { selector: "#file", files: ["/work/a.pdf"] }], ["hover", { ref: "e3" }],
      ["dialog", { accept: true }], ["dialog", { accept: false }], ["tab_close", { tab: "t1" }], ["close", {}], ["eval", { script: "document.title" }], ["eval", { script: "document.forms[0].submit()" }], ["batch", { steps: [{ do: "read" }, { do: "eval", script: "document.title" }] }], ["brand_new", {}],
      ["open", { url: "javascript:document.forms[0].submit()" }], ["open", { url: "javascript:1/document.forms[0].submit()" }], ["open", { url: "data:text/html,<script>document.forms[0].submit()</script>" }],
      ["batch", { steps: [{ do: "read" }, { do: "uncheck", selector: "#alarm" }] }],
    ] as const) expect.soft(await use(tool, args), `${tool} ${JSON.stringify(args)}`).toBe(READ_ONLY_STEP);
    expect(reached).toEqual(looked);
  });

  it("asks about the button a step of the control tool found, as about the same click by hand", async () => {
    const found = (name: string, kind = "button") => ({ number: 1, page: 1, kind, name, beside: "", language: "en", twins: false, x: 5, y: 5 });
    const asked: string[] = [];
    const { use, reached } = pageAt("https://shop.example/checkout", YES, {
      stopped: async (_turn, { kind, button }, { name, args }) => { asked.push([kind, button, name, args.text].filter(Boolean).join(" ")); return "Ask first."; },
    });
    await use("control", { do: "scene" });
    await use("control", { do: "find", wanted: { name: "Pay now" }, waitMs: 0, knownQuestion: null });
    await use("control", { do: "type", at: found("Note", "textbox"), text: "Ring twice" });
    expect(reached).toEqual(["control", "control", "control"]);
    await use("control", { do: "press", at: found("Pay now") });
    await use("control", { do: "press", at: found("Delete account") });
    await use("control", { do: "key", key: "Enter" });
    expect(asked).toEqual(["buy Pay now agent_browser_click Pay now", "browser-commit Delete account agent_browser_click Delete account", "buy Enter agent_browser_press"]);
    expect(reached).toHaveLength(3);
  });

  it("uses up the yes when the call breaks off after the press", async () => {
    const { session, use } = pageAt("https://shop.example/checkout", Promise.resolve("Show the order first."), {
      browserToolCall: async (_session, _spec, _method, params) => {
        const { name } = params as { name: string };
        if (name === "agent_browser_click") throw new Error("The turn was stopped.");
        return { content: [{ type: "text", text: name === "agent_browser_snapshot" ? SNAPSHOT : "https://shop.example/checkout" }] };
      },
    });
    await use("snapshot");
    purchaseGate.grant(session, "$45.00");
    await expect(use("click", { selector: "text=Pay now" })).rejects.toThrow("stopped");
    expect(await use("click", { selector: "text=Pay now" })).toBe("Show the order first.");
  });

  it("takes one purchase for one yes, also in one call", async () => {
    const { session, use, reached } = pageAt("https://shop.example/checkout", YES);
    await use("snapshot");
    purchaseGate.grant(session, "$45.00");
    expect(await use("batch", { steps: [{ do: "click", ref: "e2" }, { do: "click", ref: "e2" }] })).toContain("one purchase at a time");
    expect(reached).toEqual(["snapshot"]);
  });

  function checkoutShowing(lines: () => string) {
    const pressed: unknown[] = [];
    const page = pageAt("https://shop.example/checkout", Promise.resolve("Show the order first."), {
      browserToolCall: async (_session, _spec, _method, params) => {
        const { name, arguments: args } = params as { name: string; arguments: { selector?: string; script?: string } };
        if (name === "agent_browser_click") pressed.push(args.selector);
        const text = name === "agent_browser_get_url" ? "https://shop.example/checkout" : name === "agent_browser_eval" && args.script?.includes("innerText") ? JSON.stringify(lines()) : "done";
        return { content: [{ type: "text", text }] };
      },
    });
    return { ...page, pressed };
  }
  const PAY = { selector: "text=Pay now" };

  it("does not pay when the page shows another total than the confirmed one, until that one is confirmed", async () => {
    const { session, use, pressed } = checkoutShowing(() => "Steel kettle $45.00 | Total $61.00");
    purchaseGate.grant(session, "$45.00");
    expect(await use("click", PAY)).toContain("call confirm_purchase again");
    expect(await use("click", PAY)).toBe("Show the order first.");
    expect(pressed).toEqual([]);
    purchaseGate.grant(session, "$61.00");
    expect(await use("click", PAY)).toBe("done");
    expect(pressed).toEqual([PAY.selector]);
  });

  it.each(["Total $45.00", "Steel kettle, 2 left", ""])("pays a confirmed purchase when the page shows %j", async (lines) => {
    const { session, use, pressed } = checkoutShowing(() => lines);
    purchaseGate.grant(session, "$45.00");
    expect(await use("click", PAY)).toBe("done");
    expect(pressed).toEqual([PAY.selector]);
  });

  it.each([{}, { mayTryOnce: true }])("does not pay together with other steps, and pays once it is asked alone: %j", async (given) => {
    const { session, use, pressed } = checkoutShowing(() => "Total $45.00");
    purchaseGate.grant(session, "$45.00", given);
    expect(await use("click", PAY, true)).toContain("did not take this step");
    expect(await use("batch", { steps: [{ do: "check", selector: "#express" }, { do: "click", ...PAY }] })).toContain("ran none of these steps");
    expect(pressed).toEqual([]);
    expect(await use("click", PAY)).toBe("done");
    expect(pressed).toEqual([PAY.selector]);
  });

  it("still asks about Enter at the checkout after a confirmed payment", async () => {
    const { session, use, asked } = pageAt("https://shop.example/checkout", YES);
    await use("snapshot");
    purchaseGate.grant(session, "$45.00");
    await use("press", { key: "Enter" });
    expect(asked.map(({ kind, button }) => [kind, button])).toEqual([["browser-commit", "Enter"]]);
  });

  it("asks nothing with full access, paying included", async () => {
    const { use, asked, reached } = pageAt("https://shop.example/checkout", Promise.resolve("Show the order first."), { modeOf: () => "full" });
    await use("snapshot");
    await use("click", { ref: "e2" });
    expect([asked, reached]).toEqual([[], ["snapshot", "click e2"]]);
  });
});

const hasGnuTools = spawnSync("readlink", ["--version"], { encoding: "utf8" }).stdout?.includes("GNU") === true;
const HOME = "/home/cua";

describe.skipIf(!hasGnuTools)("files for a web page in the browser of a virtual computer", () => {
  const folders: string[] = [];
  const folder = () => { const made = realpathSync(mkdtempSync(join(tmpdir(), "tako-page-uploads-"))); folders.push(made); return made; };
  afterEach(() => { for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true }); });

  function pageInComputer() {
    const computerHome = folder(), attachments = folder(), received: string[][] = [];
    const here = (path: string) => path.replaceAll(HOME, computerHome);
    const onComputer: RunOnComputer = async ([program, ...args], { input }) =>
      ({ stdout: execFileSync(program!, args.map(here), { input: input ? await buffer(input) : "", encoding: "utf8" }) });
    const save = (path: string, text: string) => { mkdirSync(dirname(here(path)), { recursive: true }); writeFileSync(here(path), text); return path; };
    const attach = (text: string) => { const path = join(attachments, "5f3a.pdf"); writeFileSync(path, text); return path; };
    const { computers, call } = browserCalls({
      computerCallGate: async () => ({ held: false, helpOpen: false }),
      computerOfBrowser: async () => onComputer,
      browserIntegration: async () => ({ profile: "", session: SESSION, spec: { command: "agent-browser", args: [], env: {} }, integration: { command: "agent-browser", args: [], env: {} } }),
      browserToolCall: (async (_session: string, _spec: unknown, _method: string, params: { arguments: { files: string[] } }) => {
        received.push(params.arguments.files);
        return { content: [{ type: "text", text: "uploaded" }] };
      }) as unknown as BrowserCallDeps<BrowserTurn>["browserToolCall"],
      browserChat: { used() {}, screenshot() {} } as unknown as BrowserCallDeps<BrowserTurn>["browserChat"],
      messageFileRootsForThread: () => [attachments],
      attachmentNameInThread: () => "Invoice March.pdf",
      noteVpsTurnActivity() {},
      liveTurn: () => null,
    });
    computers.open(turnIn("chat"), { host: "box", name: "Cloudy", shows() {}, awake: () => ({ runId: "computer", program: { command: "", args: [], env: {}, realMouse: "always", sessionName: "", forget() {} } }), wake: () => new Promise(() => {}), pointed() {} });
    return {
      received, computerHome, attachments, save, attach,
      upload: (...files: string[]) => call(turnIn("chat"), { method: "tools/call", params: { name: "agent_browser_upload", arguments: { selector: "#cv", files } } }, new AbortController().signal),
      read: (path: string) => ({ name: basename(path), text: readFileSync(here(path), "utf8") }),
    };
  }

  it("gives the page a file saved there where it is and a file of the chat as a copy there, each under its own name", async () => {
    const { upload, save, attach, received, read } = pageInComputer();
    const drawn = save(`${HOME}/Pictures/two words.png`, "drawn there"), attached = attach("from the chat");
    await upload(attached, drawn);
    await upload(attached);
    const [[copy, kept], [again]] = received as [[string, string], [string]];
    expect(kept).toBe(drawn);
    expect(copy.startsWith(`${HOME}/`)).toBe(true);
    expect(again).not.toBe(copy);
    expect([copy, again].map(read)).toEqual(Array(2).fill({ name: "Invoice March.pdf", text: "from the chat" }));
  });

  it("keeps a copy for a day", async () => {
    const { upload, attach, received, computerHome } = pageInComputer();
    const attached = attach("from the chat");
    await upload(attached);
    const first = received[0]![0]!.replace(HOME, computerHome), dayAgo = new Date(Date.now() - 25 * 60 * 60_000);
    await upload(attached);
    expect(existsSync(first)).toBe(true);
    utimesSync(dirname(first), dayAgo, dayAgo);
    await upload(attached);
    expect(existsSync(first)).toBe(false);
  });

  it("says which file is missing and hands the page none", async () => {
    const { upload, save, received } = pageInComputer();
    const saved = save(`${HOME}/workspace/report.pdf`, "report");
    expect(await upload(saved, `${HOME}/workspace/no-report.pdf`)).toMatchObject({ isError: true, content: [{ text: expect.stringContaining(`No file was found at ${HOME}/workspace/no-report.pdf`) }] });
    expect(received).toEqual([]);
  });

  it("keeps the person's secrets, links, folders and everything outside the home folder from the page", async () => {
    const { upload, save, computerHome, received } = pageInComputer();
    const secret = save(`${HOME}/workspace/.tako-secrets/key`, "secret");
    symlinkSync(join(computerHome, "workspace", ".tako-secrets"), join(computerHome, "workspace", "notes"));
    const outside = join(folder(), "outside");
    writeFileSync(outside, "outside");
    for (const path of [secret, `${HOME}/workspace/notes/key`, `${HOME}/workspace`, outside, `${HOME}/../..${outside}`]) {
      expect(await upload(path), path).toMatchObject({ isError: true });
    }
    expect(received).toEqual([]);
  });
});
