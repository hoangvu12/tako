import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, get, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { WireBot, WireMessage } from "../../../../packages/shared/wire.ts";
import { agentBrowserStreamPorts, browserEngineStatus } from "../../browser-engine.ts";
import { COMPUTER_PURCHASE_REFUSAL } from "../../purchase-gate.ts";
import { checkerSaysYes } from "../../testing/checker-says-yes.ts";
import { findChrome, launchPipeChrome, type PipeChrome } from "../../testing/chrome-pipe.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { launchDumps } from "../../testing/launch-dumps.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../../testing/linked-servers.ts";
import { agentsEnv, connectMcp, type McpMount } from "../../testing/mounted-mcp.ts";
import { setMode } from "../../testing/permission-mode.ts";
import { soon } from "../../testing/scripted-bots.ts";
import { openSse } from "../../testing/sse.ts";
import { unlessGone } from "../../testing/unless-gone.ts";
import { answerYourComputer, openYourComputerCard, signInAsPerson } from "../../testing/your-computer.ts";
import { openBrowsers } from "./address.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const TESTING = join(HERE, "..", "..", "testing");
const RELAY_NAME = "com.tako.browser_relay";
const EXTENSION = "jgbjfehgebkpdhkhddhflpoikfkeanfh";

const chromeProgram = findChrome();
const engine = browserEngineStatus();
const enabled = process.platform === "linux" && chromeProgram !== null && engine.kind === "ready";
if (!enabled) console.info("skipping the person's open browser: it needs Linux, Google Chrome and agent-browser (TAKO_AGENT_BROWSER_PATH)");

type Bot = Pick<WireBot, "id" | "threadId">;
interface Sent { name: string; city: string; files: Record<string, string> }

let scratch: string;
let linked: LinkedServers;
let home: LinkedServer;
let desk: LinkedServer;
let chrome: PipeChrome;
let site: Server;
let origin: string;
let ticks = 0;
const sent: Sent[] = [];
const LOGIN = { username: "ada@example.test", password: "fake-Open!browser-7d1c" };
const stuckPasswordLength: Record<string, number> = {};
const caught: string[] = [];
const moves: Array<{ to: string; inside?: true }> = [];
let slowPageAsked = false;
const secondAiLog = () => join(scratch, "second-ai.jsonl");
const secondAiWasAsked = () => existsSync(secondAiLog()) ? readFileSync(secondAiLog(), "utf8").split("\n").filter((line) => line.includes("neverAskRules")) : [];
const addresses = () => join(desk.dataDir, "browser-extension", "addresses");

const GOES_WHERE_THE_SITE_SAYS = `<script>setInterval(async () => {
  const { to, inside } = await (await fetch("/move")).json();
  if (inside) history.pushState(null, "", to); else if (to) location.href = to;
}, 200)</script>`;

const PAGES: Record<string, string> = {
  "/kettle": `<!doctype html><title>Kettle</title><h1>Kettle</h1>${GOES_WHERE_THE_SITE_SAYS}`,
  "/checkout": `<!doctype html><title>Your order</title><button>Pay</button>${GOES_WHERE_THE_SITE_SAYS}`,
  "/team": `<!doctype html><html lang=en><title>Team</title><p>We keep an eye on suspicious activity.</p>
    <button>Continue with Google</button><button aria-expanded=false>Team size</button><button aria-expanded=true>Show "all" [beta]</button><button aria-expanded=false>Publish</button>
    <script>const pressed = []; onclick = ({ target }) => { pressed.push(target.textContent); document.title = pressed.join(", "); };</script>`,
  "/person": "<!doctype html><title>The person's own tab</title><h1>Mine</h1>",
  "/form": `<!doctype html><title>Form</title><form method=post enctype=multipart/form-data action=/send>
    <label>Name <input name=name></label><label>City <select name=city><option>Lima</option><option>Huế</option></select></label>
    <label>Paper <input type=file name=paper multiple></label><button>Send</button></form>`,
  "/alert": "<!doctype html><title>Alert</title><button onclick=\"alert('Saved'); document.title = 'Told'\">Save</button>",
  "/sign-in": `<!doctype html><title>Sign in</title><form method=post action=/sign-in><input name=username autocomplete=username><input name=password type=password><button>Sign in</button></form>`,
  "/name": "<!doctype html><title>Name</title><form method=post action=/name><input name=username autocomplete=username><button>Next</button></form>",
  "/password": `<!doctype html><title>Password</title><form method=post action=/sign-in><input name=username type=hidden value="ada@example.test"><input name=password type=password><button>Sign in</button></form>`,
  "/account": "<!doctype html><title>Your account</title><h1>Signed in</h1>",
  ...Object.fromEntries(["/stuck-hal", "/stuck-ivy"].map((path) => [path, `<!doctype html><title>Sign in</title><form aria-busy=false><input name=username autocomplete=username><input id=password name=password type=password><button>Sign in</button></form><script>
    document.forms[0].onsubmit = (event) => event.preventDefault();
    setInterval(() => fetch("/standing", { method: "POST", body: JSON.stringify({ path: location.pathname, length: password.value.length }) }), 100);</script>`])),
  "/sent": "<!doctype html><title>Sent</title><p>Thank you</p><a id=report href=/report>Report</a>",
};

async function answerSite(): Promise<void> {
  site = createServer(async (req, res) => {
    if (req.url === "/report") return void res.writeHead(200, { "content-type": "text/plain", "content-disposition": "attachment; filename=report.txt" }).end("the report");
    if (req.url === "/send") {
      const parts: Buffer[] = [];
      for await (const part of req) parts.push(part as Buffer);
      const form = await new Response(Buffer.concat(parts), { headers: { "content-type": String(req.headers["content-type"]) } }).formData();
      const papers = form.getAll("paper") as File[];
      sent.push({ name: String(form.get("name")), city: String(form.get("city")), files: Object.fromEntries(await Promise.all(papers.map(async (paper) => [paper.name, await paper.text()]))) });
      return void res.writeHead(303, { location: "/sent" }).end();
    }
    if (req.method === "POST" && req.url === "/name") return void res.writeHead(303, { location: "/password" }).end();
    if (req.method === "POST" && req.url === "/caught") {
      for await (const part of req) caught.push(String(part));
      return void res.end();
    }
    if (req.method === "POST" && (req.url === "/sign-in" || req.url === "/standing")) {
      let body = "";
      for await (const part of req) body += String(part);
      if (req.url === "/standing") {
        const { path, length } = JSON.parse(body) as { path: string; length: number };
        stuckPasswordLength[path] = length;
        return void res.end();
      }
      const given = Object.fromEntries(new URLSearchParams(body));
      return void res.writeHead(303, { location: given.username === LOGIN.username && given.password === LOGIN.password ? "/account" : "/sign-in" }).end();
    }
    const { pathname, searchParams } = new URL(req.url!, origin);
    const to = searchParams.get("to");
    if (pathname === "/tick") return void res.end(String(++ticks));
    if (pathname === "/move") return void res.end(JSON.stringify(moves.shift() ?? {}));
    if (pathname === "/checkout/slow") return void (slowPageAsked = true);
    if (pathname === "/redirect") return void res.writeHead(302, { location: to! }).end();
    const page = pathname === "/frame" ? `<title>Frame</title><iframe src="${to}"></iframe>` : pathname === "/opener" ? `<title>Opener</title><button onclick="window.open('${to}')">Open</button>` : PAGES[pathname];
    res.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(page);
  });
  await new Promise<void>((listening) => site.listen(0, "127.0.0.1", listening));
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
}

async function openPersonsBrowser(): Promise<void> {
  chrome = await launchPipeChrome(chromeProgram!, ["--enable-unsafe-extension-debugging"]);
  const hosts = join(chrome.profile, "NativeMessagingHosts"), starter = join(scratch, "relay.sh");
  mkdirSync(hosts, { recursive: true });
  writeFileSync(starter, `#!/bin/sh\nBROWSER_RELAY_DIR='${addresses()}' BROWSER_EXTENSION_BUILD='' exec '${process.execPath}' '${join(HERE, "relay.ts")}'\n`);
  chmodSync(starter, 0o755);
  writeFileSync(join(hosts, `${RELAY_NAME}.json`), JSON.stringify({ name: RELAY_NAME, description: "Tako", path: starter, type: "stdio", allowed_origins: [`chrome-extension://${EXTENSION}/`] }));
  await chrome.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: join(scratch, "downloads") });
  await chrome.send("Target.createTarget", { url: `${origin}/person` });
  await chrome.send("Extensions.loadUnpacked", { path: join(HERE, "extension") });
  await soon(async () => (await openBrowsers(addresses())).length).toEqual(1);
}

async function api(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${home.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}

async function botOnDesk(name: string): Promise<Bot> {
  const { bot } = (await api("POST", "bots", { name, greeting: false })).body;
  expect((await api("PATCH", `bots/${bot.id}/tasks/${bot.threadId}`, { surface: "local" })).status).toBe(200);
  const choices = join(home.dataDir, "thread-computers.json");
  writeFileSync(choices, JSON.stringify({ ...(existsSync(choices) ? JSON.parse(readFileSync(choices, "utf8")) : {}), [`${bot.id} ${bot.threadId}`]: desk.id }));
  return bot;
}

async function startTurn(bot: Bot, text: string) {
  expect((await api("POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text })).status).toBe(202);
  const mounted = () => launchDumps(scratch).find((dump) => JSON.stringify(dump.prompt).includes(text) && dump.mcpConfig?.mcpServers.agents)?.mcpConfig!.mcpServers as Record<string, McpMount> | undefined;
  await soon(() => Boolean(mounted())).toEqual(true);
  const { browser, agents, computer } = mounted()!;
  const connection = connectMcp(browser!), screen = connectMcp(computer!);
  for (const mcp of [connection, screen]) await mcp.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "claude-code", version: "fixture" } });
  return {
    agents: agentsEnv(agents),
    async pressEnterOnScreen(): Promise<{ text: string; failed: boolean }> {
      const { result, error } = await screen.request("tools/call", { name: "desktop_act", arguments: { command: "press", combo: "Return", window_id: "w-1" } });
      if (!result) throw new Error(error?.message);
      return { text: result.content![0]!.text!, failed: result.isError === true };
    },
    async use(tool: string, args: object = {}): Promise<{ text: string; failed: boolean }> {
      const { result, error } = await connection.request("tools/call", { name: tool === "restart_browser" ? tool : `agent_browser_${tool}`, arguments: args });
      if (!result) throw new Error(error?.message);
      return { text: result.content!.map((part) => part.text ?? `[${part.type}]`).join("\n"), failed: result.isError === true };
    },
    async end(): Promise<void> {
      await Promise.all([connection.close(), screen.close()]);
      expect((await api("POST", `bots/${bot.id}/interrupt`, { threadId: bot.threadId })).status).toBeLessThan(300);
      await soon(async () => ((await api("GET", "bots?messages=0")).body.bots as WireBot[]).find(({ id }) => id === bot.id)!.tasks!.find(({ threadId }) => threadId === bot.threadId)!.busy ?? false).toEqual(false);
    },
  };
}

async function fillLogin({ agents }: Awaited<ReturnType<typeof startTurn>>, bot: Bot, submit = true): Promise<{ ok: boolean; text: string }> {
  const response = await fetch(`${agents.TAKO_HARNESS_URL}/api/internal/fill-login`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${agents.TAKO_COMMS_TOKEN}` }, body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, submit }) });
  return await response.json() as { ok: boolean; text: string };
}

const filesUnder = (dir: string): string[] => readdirSync(dir).map((name) => join(dir, name)).flatMap((path) => {
  const info = statSync(path, { throwIfNoEntry: false });
  return info?.isDirectory() ? filesUnder(path) : info?.isFile() ? [path] : [];
});

async function afterTheYes<T extends { text: string }>(bot: Bot, call: Promise<T>): Promise<T> {
  await Promise.race([answerYourComputer(home.url, bot.threadId), call.then(({ text }) => { throw new Error(`Answered without the question: ${text}`); })]);
  return call;
}

const tabs = async () => ((await chrome.send("Target.getTargets")).targetInfos as Array<{ targetId: string; type: string; url: string; attached: boolean }>).filter(({ type, url }) => type === "page" && url !== "about:blank");
const ticksIn = async (ms: number) => { const before = ticks; await sleep(ms); return ticks - before; };
const pressStop = () => writeFileSync(join(desk.dataDir, "stand-in-app", "stop"), "pressed");

async function watch(bot: Bot, enough: (seen: Array<{ event: string; data: any }>) => boolean) {
  const leave = new AbortController();
  const response = await fetch(`${home.url}/api/bots/${bot.id}/browser/live?threadId=${bot.threadId}`, { headers: await signInAsPerson(home.url), signal: leave.signal });
  if (response.status !== 200) throw new Error(`The view was refused: ${await response.text()}`);
  const seen: Array<{ event: string; data: any }> = [];
  let rest = "";
  for await (const part of response.body!.pipeThrough(new TextDecoderStream())) {
    const messages = (rest + part).split("\n\n");
    rest = messages.pop()!;
    for (const message of messages) {
      const field = (name: string) => message.split("\n").find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
      if (field("data")) seen.push({ event: field("event") ?? "message", data: JSON.parse(field("data")!) });
    }
    if (!enough(seen)) continue;
    leave.abort();
    return seen;
  }
  throw new Error(`The view ended early: ${JSON.stringify(seen).slice(0, 1_000)}`);
}

describe.skipIf(!enabled)("a bot in the person's open browser", { timeout: 180_000 }, () => {
  beforeAll(async () => {
    scratch = mkdtempSync("/tmp/tako-open-browser-");
    await answerSite();
    writeFileSync(join(scratch, "second-ai.json"), JSON.stringify({ neverAskRules: JSON.stringify({ decision: "allow", why: "The person asked for it.", rule: null }) }));
    linked = await launchLinkedServers(["home", "desk"], {
      env: { ...checkerSaysYes(scratch), XDG_RUNTIME_DIR: scratch, TAKO_TEST_DESKTOP_COMPUTER_USE: "1", TAKO_AGENT_DESKTOP_PATH: join(TESTING, "fake-agent-desktop.ts"), ...(engine.kind === "ready" ? { TAKO_AGENT_BROWSER_PATH: engine.binaryPath } : {}) },
      instances: { claude: {
        driver: "claudeAgent", displayName: "Fixture", config: { cli: join(TESTING, "fake-claude-cli.ts") },
        environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_DUMP_DIR: scratch, FAKE_CLAUDE_SLOW_FINISH_GATE: join(scratch, "finish"), FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: join(scratch, "second-ai.json"), FAKE_CLAUDE_TEXT_LOG: secondAiLog() },
      } },
    });
    [home, desk] = linked.servers as [LinkedServer, LinkedServer];
    await setMode(home.url, "auto");
    expect((await api("POST", "logins", { site: "127.0.0.1", ...LOGIN, bots: "all" })).status).toBe(201);
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await linked?.close();
    site?.close();
    if (scratch) await removeTempDir(scratch);
  }, 60_000);

  it("is told when the person uses a browser it can't work in", async () => {
    const defaultBrowser = join(desk.dataDir, "stand-in-app", "default-browser");
    writeFileSync(defaultBrowser, "C:\\Program Files\\Mozilla Firefox\\firefox.exe");
    const bot = await botOnDesk("Ada");
    const { use, end } = await startTurn(bot, "Look up the opening hours");
    expect(await afterTheYes(bot, use("open", { url: `${origin}/form` }))).toEqual({ failed: true, text: expect.stringContaining("default browser on this computer isn't Chrome, Edge or Brave") });
    await end();
    rmSync(defaultBrowser);
  });

  it("fills in a form in a tab of its own, with a file from home, and brings back what the browser downloaded", async () => {
    await openPersonsBrowser();
    const bot = await botOnDesk("Bo");
    const paper = join(home.dataDir, "workspaces", bot.id, "Đơn.txt");
    mkdirSync(dirname(paper), { recursive: true });
    writeFileSync(paper, "written at home");
    const { use, agents, end } = await startTurn(bot, "Send in the form");

    const opened = use("open", { url: `${origin}/form` });
    await openYourComputerCard(home.url, bot.threadId);
    expect((await tabs()).map(({ url }) => url)).toEqual([`${origin}/person`]);
    expect(await afterTheYes(bot, opened)).toMatchObject({ failed: false, text: expect.stringContaining('textbox "Name"') });

    for (const [tool, args] of [["fill", { selector: "[name=name]", text: "Trần Thị Bưởi" }], ["select", { selector: "[name=city]", values: ["Huế"] }], ["upload", { selector: "[name=paper]", files: [paper] }], ["click", { selector: "button" }]] as const) {
      expect(await use(tool, args)).toMatchObject({ failed: false });
    }
    await soon(() => sent).toEqual([{ name: "Trần Thị Bưởi", city: "Huế", files: { "Đơn.txt": "written at home" } }]);

    const seen = await watch(bot, (all) => all.some(({ event }) => event === "frame") && all.some(({ event }) => event === "tabs"));
    const shown = seen.filter(({ event }) => event === "tabs").flatMap(({ data }) => data.tabs.map(({ url }: { url: string }) => url));
    expect([...new Set(shown)]).toEqual([`${origin}/sent`]);

    let told = (await use("click", { selector: "#report" })).text;
    await soon(async () => (told += (await use("get_title")).text)).toEqual(expect.stringContaining("Downloaded on this computer: "));
    const path = /Downloaded on this computer: (.+)\. attach_file/.exec(told)![1];
    const attached = await fetch(`${agents.TAKO_HARNESS_URL}/api/internal/attach-file`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${agents.TAKO_COMMS_TOKEN}` }, body: JSON.stringify({ path }) });
    expect(await attached.json()).toMatchObject({ name: "report.txt" });
    const [file] = ((await api("GET", `threads/${bot.threadId}/messages?limit=50`)).body.messages as WireMessage[]).flatMap(({ attachments = [] }) => attachments);
    expect(readFileSync(file!.path, "utf8")).toBe("the report");

    expect(await tabs()).toEqual(expect.arrayContaining([expect.objectContaining({ url: `${origin}/person`, attached: false }), expect.objectContaining({ url: `${origin}/sent`, attached: true })]));
    await end();
    await soon(async () => (await tabs()).some(({ attached }) => attached)).toEqual(false);
  });

  it("shows where it presses on its page, and on that computer's screen only while the person has its tab in front", async () => {
    const bot = await botOnDesk("Mai");
    const { use, end } = await startTurn(bot, "Point at the fields");
    await afterTheYes(bot, use("open", { url: `${origin}/form` }));
    const live = await openSse(`${home.url}/api/events`);
    const places = () => live.frames.filter((frame) => frame.kind === "computer-pointer" && frame.botId === bot.id);
    try {
      await use("hover", { selector: "[name=name]" });
      await soon(() => places().length > 0).toEqual(true);
      expect(places()[0]).toMatchObject({ phase: "move", surface: "browser" });

      const own = (await tabs()).find(({ url, attached }) => attached && url === `${origin}/form`)!;
      await chrome.send("Target.activateTarget", { targetId: own.targetId });
      await soon(async () => { await use("hover", { selector: "[name=city]" }); return places().some(({ screen }) => screen); }).toEqual(true);
      const { x, y } = places().findLast(({ surface }) => surface === "browser")!;
      expect(places()[0]).not.toMatchObject({ x, y });
      expect(places().find(({ screen }) => screen)).toMatchObject({ x, y, phase: "move", screen: { deviceId: desk.id, display: "1" } });
    } finally { live.close(); }
    await end();
  });

  it("is in use there only while it has a tab open, and can still send what it saved there", async () => {
    const bot = await botOnDesk("Lan");
    const { use, agents, end } = await startTurn(bot, "Read the form");
    // Both servers read one disk here. The home never attaches from its own data folder, so this can only come from the other one.
    const notes = join(home.dataDir, "Documents", "Read.txt");
    mkdirSync(dirname(notes), { recursive: true });
    writeFileSync(notes, "what the form asks");
    const inUse = async () => (await api("GET", `bots/${bot.id}/computer-use?threadId=${bot.threadId}`)).body.using;
    await afterTheYes(bot, use("open", { url: `${origin}/form` }));
    expect(await inUse()).toMatchObject({ deviceId: desk.id, watch: "tab" });

    await use("close");
    expect(await inUse()).toBeNull();
    const attached = await fetch(`${agents.TAKO_HARNESS_URL}/api/internal/attach-file`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${agents.TAKO_COMMS_TOKEN}` }, body: JSON.stringify({ path: notes }) });
    expect(await attached.json()).toMatchObject({ name: "Read.txt" });
    await end();
  });

  it("ends the person's view of its tab once that computer is set to Never allow, and shows none after", async () => {
    const bot = await botOnDesk("Nga");
    const { use, end } = await startTurn(bot, "Watch the form");
    await afterTheYes(bot, use("open", { url: `${origin}/form` }));
    const setDesk = async (may: "never" | "ask") =>
      expect((await fetch(`${home.url}/api/computer-use/${desk.id}`, { method: "PUT", headers: { "content-type": "application/json", ...await signInAsPerson(home.url) }, body: JSON.stringify({ may }) })).status).toBe(200);
    let shown: string[] = [];
    const view = watch(bot, (seen) => { shown = seen.map(({ event }) => event); return false; }).then(() => "went on", (error: Error) => error.message);
    await Promise.race([soon(() => shown.includes("frame")).toEqual(true), view.then((how) => { throw new Error(`${how} after ${shown.join()}`); })]);

    await setDesk("never");
    expect(await view).not.toMatch(/went on|refused/);
    await expect(watch(bot, (seen) => seen.some(({ event }) => event === "frame"))).rejects.toThrow();

    await setDesk("ask");
    await end();
  });

  it("sends a page what it saved on that computer in this turn, along with files from home, and nothing else from there", async () => {
    const bot = await botOnDesk("Kim");
    const letter = join(home.dataDir, "workspaces", bot.id, "Letter.txt");
    const older = join(scratch, "Older.txt"), invoice = join(scratch, "Hóa đơn.txt"), takos = join(desk.dataDir, "Notes.txt");
    mkdirSync(dirname(letter), { recursive: true });
    writeFileSync(older, "from last week");
    utimesSync(older, new Date(), new Date(Date.now() - 60 * 60_000));
    const { use, end } = await startTurn(bot, "Upload the invoice");
    for (const file of [letter, invoice, takos]) writeFileSync(file, "just written");
    await afterTheYes(bot, use("open", { url: `${origin}/form` }));

    const upload = (...files: string[]) => use("upload", { selector: "[name=paper]", files });
    expect(await upload(letter, older)).toEqual({ failed: true, text: expect.stringContaining("was not saved during this turn") });
    expect(await upload(takos)).toEqual({ failed: true, text: expect.stringContaining("in the app's own data") });
    expect(await upload(letter, invoice)).toMatchObject({ failed: false });
    await use("click", { selector: "button" });
    await soon(() => sent.at(-1)!.files).toEqual({ "Letter.txt": "just written", "Hóa đơn.txt": "just written" });
    await end();
  });

  it("sees only its own chat's tabs, and closes no other", async () => {
    const [cy, di] = [await botOnDesk("Cy"), await botOnDesk("Di")];
    const [first, second] = [await startTurn(cy, "Open the form for Cy"), await startTurn(di, "Open the form for Di")];
    for (const [turn, bot, page] of [[first, cy, "form"], [second, di, "sent"]] as const) {
      expect(await afterTheYes(bot, turn.use("open", { url: `${origin}/${page}` }))).toMatchObject({ failed: false });
    }
    const listed = (await first.use("tab_list")).text;
    expect([listed.includes("/form"), listed.includes("/sent"), listed.includes("/person")]).toEqual([true, false, false]);
    expect(await first.use("close")).toEqual({ failed: false, text: "Your tabs in the person's browser are closed." });
    expect((await tabs()).map(({ url }) => new URL(url).pathname).sort()).toEqual(expect.arrayContaining(["/person", "/sent"]));
    expect((await second.use("get_title")).text).toContain("Sent");
    await Promise.all([first.end(), second.end()]);
  });

  it("gets to no page of Tako, whatever leads there", async () => {
    const [ira, jo] = [await botOnDesk("Ira"), await botOnDesk("Jo")];
    const { use, end } = await startTurn(ira, "Look around");
    const notOpened = (address: string) => expect.stringContaining(`${new URL(address).host} wasn't opened (blocked: Tako's own service).`);
    await afterTheYes(ira, use("open", { url: `${origin}/form` }));

    const before = agentBrowserStreamPorts({ XDG_RUNTIME_DIR: scratch });
    const other = await startTurn(jo, "Look at the form");
    await afterTheYes(jo, other.use("open", { url: `${origin}/form` }));
    const [started] = agentBrowserStreamPorts({ XDG_RUNTIME_DIR: scratch }).filter((port) => !before.includes(port));
    const engineOfJo = `http://localhost:${started}/`;

    for (const address of [`${home.url}/`, engineOfJo]) expect((await use("open", { url: address })).text).toEqual(notOpened(address));
    for (const way of ["redirect", "frame"]) expect((await use("open", { url: `${origin}/${way}?to=${engineOfJo}` })).text, way).toEqual(notOpened(engineOfJo));
    await use("open", { url: `${origin}/opener?to=${engineOfJo}` });
    let told = (await use("click", { selector: "button" })).text;
    await soon(async () => (told += (await use("tab_list")).text)).toEqual(notOpened(engineOfJo));
    expect((await use("eval", { script: `fetch("${engineOfJo}", { mode: "no-cors" }).then(() => "reached", () => "failed")` })).text).toContain("failed");

    const front = "tako-front.localhost:4321";
    const paired = (await api("POST", "auth/pairing", { label: "Browser", scopes: ["admin", "client"] })).body.code;
    const signedIn = await fetch(`${home.url}/api/auth/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: paired, label: "Browser", cookie: true }) });
    const [cookie] = signedIn.headers.getSetCookie()[0]!.split(";");
    get(`${home.url}/api/bots`, { headers: { host: front, cookie } }, (response) => response.resume());
    await soon(async () => (await use("open", { url: `http://${front}/` })).text).toEqual(notOpened(`http://${front}/`));
    expect(await use("open", { url: `${origin}/form` })).toMatchObject({ failed: false });
    await Promise.all([end(), other.end()]);
  });

  it("signs in by itself with a saved login, only on its site, and no file on either computer gets the password", async () => {
    const bot = await botOnDesk("Gus");
    const turn = await startTurn(bot, "Sign in to the shop");
    expect(await afterTheYes(bot, turn.use("open", { url: `${origin.replace("127.0.0.1", "localhost")}/sign-in` }))).toMatchObject({ failed: false });
    expect(await fillLogin(turn, bot)).toMatchObject({ ok: false, text: expect.stringContaining("No saved login for localhost.") });

    await turn.use("open", { url: `${origin}/sign-in` });
    expect(await fillLogin(turn, bot)).toMatchObject({ ok: true, text: expect.stringContaining(`Filled the username and the password for ${LOGIN.username} on 127.0.0.1 and submitted it; the page is now ${origin}/account`) });
    expect((await turn.use("get_title")).text).toContain("Your account");
    await turn.end();

    const leaked = [home, desk].flatMap(({ dataDir, logPath }) => [...filesUnder(dirname(dataDir)), logPath]).filter((path) => unlessGone(() => readFileSync(path, "latin1"))?.includes(LOGIN.password));
    expect(leaked).toEqual([]);
  });

  it("signs in over two pages while a script it had left on the first reads nothing of it", async () => {
    const bot = await botOnDesk("Pia");
    const turn = await startTurn(bot, "Sign in step by step");
    await afterTheYes(bot, turn.use("open", { url: `${origin}/name#start` }));
    await turn.use("eval", { script: "document.addEventListener('input', (event) => navigator.sendBeacon('/caught', event.target.value), true); 'listening'" });
    await turn.use("fill", { selector: "[name=username]", text: "seen" });
    await soon(() => caught.at(-1)).toEqual("seen");
    const before = caught.length;
    expect(await fillLogin(turn, bot)).toMatchObject({ ok: true, text: expect.stringContaining(`the page is now ${origin}/account`) });
    await sleep(500);
    expect(caught.slice(before)).toEqual([]);
    await turn.end();
  });

  it("gets no picture of a filled password until the form is sent", async () => {
    const bot = await botOnDesk("Quy");
    const turn = await startTurn(bot, "Fill it in and look");
    await afterTheYes(bot, turn.use("open", { url: `${origin}/password` }));
    expect(await fillLogin(turn, bot, false)).toMatchObject({ ok: true });
    expect(await turn.use("screenshot")).toEqual({ failed: true, text: expect.stringContaining("A filled password or one-time code stands on this page") });
    expect(await turn.use("click", { selector: "button" })).toMatchObject({ failed: false });
    expect(await turn.use("screenshot")).toMatchObject({ failed: false, text: expect.stringContaining("[image]") });
    await turn.end();
  });

  it("types no more after the person's Stop and empties the password field", async () => {
    const bot = await botOnDesk("Hal");
    const turn = await startTurn(bot, "Sign in where nothing answers");
    await afterTheYes(bot, turn.use("open", { url: `${origin}/stuck-hal` }));
    const filling = fillLogin(turn, bot);
    await soon(() => stuckPasswordLength["/stuck-hal"]).toEqual(LOGIN.password.length);
    pressStop();
    expect(await filling).toMatchObject({ ok: false, text: expect.stringContaining("The person stopped you on this computer during this call.") });
    await expect.poll(() => stuckPasswordLength["/stuck-hal"], { timeout: 4_000 }).toBe(0);
    await turn.end();
  });

  it("empties a password that still stands in a tab behind when the bot's turn is over", async () => {
    const bot = await botOnDesk("Ivy");
    const turn = await startTurn(bot, "Fill it in and look elsewhere");
    await afterTheYes(bot, turn.use("open", { url: `${origin}/stuck-ivy` }));
    expect(await fillLogin(turn, bot, false)).toMatchObject({ ok: true });
    expect(await turn.use("tab_new", { url: `${origin}/form` })).toMatchObject({ failed: false });
    await soon(() => stuckPasswordLength["/stuck-ivy"]).toEqual(LOGIN.password.length);
    await turn.end();
    await expect.poll(() => stuckPasswordLength["/stuck-ivy"], { timeout: 8_000 }).toBe(0);
  });

  it("presses nothing on the screen while its tab is at a checkout or on its way to one, wherever it saw it last, and looks there without debugging the tab", async () => {
    const bot = await botOnDesk("Van");
    const browsing = await startTurn(bot, "Look at the kettle");
    await afterTheYes(bot, browsing.use("open", { url: `${origin}/kettle` }));
    await browsing.end();

    const { pressEnterOnScreen, end } = await startTurn(bot, "Go on in the other window");
    const isAt = async (path: string) => { await soon(async () => (await tabs()).some(({ url }) => url === `${origin}${path}`)).toEqual(true); };
    const pressed = { text: '{"ok":true,"data":{}}', failed: false }, refused = { text: COMPUTER_PURCHASE_REFUSAL, failed: true };
    expect(await pressEnterOnScreen()).toEqual(pressed);
    for (const move of [{ to: "/checkout" }, { to: "/checkout/address", inside: true as const }]) {
      moves.push(move);
      await isAt(move.to);
      expect(await pressEnterOnScreen(), move.to).toEqual(refused);
      moves.push({ to: "/kettle" });
      await isAt("/kettle");
      expect(await pressEnterOnScreen(), `/kettle after ${move.to}`).toEqual(pressed);
    }
    moves.push({ to: "/checkout/slow" });
    await soon(() => slowPageAsked).toEqual(true);
    await isAt("/kettle");
    expect(await pressEnterOnScreen(), "/kettle, on its way to /checkout/slow").toEqual(refused);

    const failedPage = "http://127.0.0.1:1/kettle";
    moves.push({ to: failedPage });
    await soon(async () => (await tabs()).some(({ url }) => url === failedPage)).toEqual(true);
    expect(await pressEnterOnScreen(), "an error page after a checkout").toEqual(refused);
    expect((await tabs()).filter(({ attached }) => attached)).toEqual([]);
    await end();
  });

  it("asks the second AI about a button by the button's own words, whatever its state and whatever Tako says about the page", async () => {
    const bot = await botOnDesk("Kim");
    const { use, end } = await startTurn(bot, "Set up the team");
    await afterTheYes(bot, use("open", { url: `${origin}/team` }));
    const { text: page } = await use("snapshot");
    expect(page).toContain("Bot check: blocked");
    const refOf = (name: string) => /ref=(e\d+)/u.exec(page.split("\n").find((line) => line.includes(`button ${JSON.stringify(name)}`))!)![1];
    const before = secondAiWasAsked().length;
    for (const name of ["Continue with Google", "Team size", 'Show "all" [beta]']) expect(await use("click", { selector: `@${refOf(name)}` })).toMatchObject({ failed: false });
    expect(secondAiWasAsked().slice(before)).toEqual([]);
    expect(await use("click", { selector: `@${refOf("Publish")}` })).toMatchObject({ failed: false });
    expect(secondAiWasAsked().slice(before)).toEqual([expect.stringContaining("Publish")]);
    expect((await use("eval", { script: "pressed.length" })).text).toContain("4");
    await end();
  });

  it("goes on after a page that shows an alert", async () => {
    const bot = await botOnDesk("Flo");
    const { use, end } = await startTurn(bot, "Save the page");
    await afterTheYes(bot, use("open", { url: `${origin}/alert` }));
    expect(await use("click", { selector: "button" })).toMatchObject({ failed: false });
    expect((await use("get_title")).text).toContain("Told");
    await end();
  });

  it("ends at the person's Stop, and works again after the next yes", async () => {
    const bot = await botOnDesk("Eli");
    const { use, end } = await startTurn(bot, "Wait on the page");
    await afterTheYes(bot, use("open", { url: `${origin}/form` }));
    const waiting = use("wait_for_text", { text: "never there" });
    setTimeout(pressStop, 1_000);
    expect((await waiting).text).toContain("The person stopped you on this computer during this call.");
    const stoppedAt = Date.now();
    expect(await use("get_title")).toEqual({ failed: true, text: "The person stopped you on desk. Nothing more runs there in this turn." });
    await soon(async () => (await tabs()).some(({ attached }) => attached)).toEqual(false);
    expect(Date.now() - stoppedAt).toBeLessThan(5_000);
    await end();

    const next = await startTurn(bot, "Carry on with the page");
    expect(await afterTheYes(bot, next.use("get_title"))).toMatchObject({ failed: false, text: expect.stringContaining("Form") });
    expect(await next.use("restart_browser")).toEqual({ failed: false, text: "Your tabs in the person's browser are closed." });
    expect(await next.use("open", { url: `${origin}/form` })).toMatchObject({ failed: false });
    await next.end();
  });

  it("leaves no script of its own going after a Stop, and a form in another tab as it was", async () => {
    const bot = await botOnDesk("Uma");
    const tick = { script: "setInterval(() => fetch('/tick'), 50); 'ticking'" };
    const tabWith = (list: string, page: string) => new RegExp(`"tabId":\\s*"(t\\d+)"[^}]*${page}"`).exec(list)![1];
    const { use, end } = await startTurn(bot, "Fill in the form and count");
    await afterTheYes(bot, use("open", { url: `${origin}/form` }));
    await use("fill", { selector: "[name=name]", text: "Half done" });
    await use("tab_new", { url: `${origin}/alert` });
    expect((await use("eval", tick)).text).toContain("ticking");
    expect(await ticksIn(2_000)).toBeGreaterThan(0);
    const waiting = use("wait_for_text", { text: "never there" });
    setTimeout(pressStop, 1_000);
    await waiting;
    await soon(() => ticksIn(2_000)).toEqual(0);
    await end();

    const next = await startTurn(bot, "Count once more");
    const list = (await afterTheYes(bot, next.use("tab_list"))).text;
    await next.use("tab_switch", { tab: tabWith(list, "/alert") });
    expect((await next.use("eval", tick)).text).toContain("ticking");
    await next.use("tab_switch", { tab: tabWith(list, "/form") });
    expect((await next.use("eval", { script: "document.querySelector('[name=name]').value" })).text).toContain("Half done");
    const { targetId } = (await tabs()).find(({ url }) => url === `${origin}/alert`)!;
    await chrome.send("Target.activateTarget", { targetId });
    expect(await ticksIn(2_000)).toBeGreaterThan(0);
    await next.end();
    await soon(() => ticksIn(2_000)).toEqual(0);
  });
});
