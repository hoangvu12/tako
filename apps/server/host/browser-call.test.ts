import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { buffer } from "node:stream/consumers";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { RunOnComputer } from "../computers/virtual/page-uploads.ts";
import { createVirtualComputers } from "../computers/virtual/virtual-computers.ts";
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
    device: () => null,
    whyNotAllowed: () => null,
    whyNoBrowser: () => null,
    onVirtualComputer: (turn) => computers.target(turn) !== null,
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
  it("runs nothing where the bot may not work, or while it has no browser and picked no computer", async () => {
    const off = browserCalls({ whyNotAllowed: () => "The person lets you use only Studio." });
    expect(await off.call(turnIn("chat"), OPEN, new AbortController().signal)).toEqual({ content: [{ type: "text", text: "The person lets you use only Studio." }], isError: true, endsScript: true });
    expect(off.attachedFor).toEqual([]);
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
    computers.open(turnIn("chat"), { host: "box", awake: () => null, wake: () => new Promise(() => {}), pointed() {} });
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
    computers.open(turnIn("chat"), { host: "box", awake: () => ({ runId: "computer", program: { command: "", args: [], env: {}, realMouse: "always", sessionName: "", forget() {} } }), wake: () => new Promise(() => {}), pointed() {} });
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
