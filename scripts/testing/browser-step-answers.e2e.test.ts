import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { agentBrowserIntegration, closeBrowserSession, prepareBrowserSessionState, resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { relayCommand, relayPorts } from "../../apps/server/browser-relay.ts";
import { BrowserRuntime, browserRuntimeEnv, type BrowserSpawnSpec } from "../../apps/server/browser-runtime.ts";
import { BrowserSteps, type StepContext } from "../../apps/server/browser-steps.ts";
import { openGate, type EgressGate } from "../../apps/server/browser/egress/gate.ts";
import { refusalFor } from "../../apps/server/browser/egress/policy.ts";
import { createBrowserLoops } from "../../apps/server/host/browser-loops.ts";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";
import { realBrowser } from "./real-browser.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
const run = enabled ? it : it.skip;

const CLOCK = `<form name=host><input name=parentElement><p id=clock>0 s</p></form><script>let t=0;setInterval(()=>{clock.textContent=++t+' s'},300)</script>`;
const STREAM = `<div id=chat></div><script>let m=0;setInterval(()=>{const d=document.createElement('div');d.textContent='message '+(++m);chat.append(d)},300);
  setInterval(()=>{if(chat.lastChild)chat.lastChild.textContent+=' word'},70)</script>`;
const SLOW = (then: string, ms = 300, read = "r.text()") => `fetch('/slow?ms=${ms}&n='+Math.random()).then(r=>${read}).then(()=>{${then}})`;
const BUTTONS = `<button id=dead>Dead</button><button id=now onclick="box.textContent='Opened at once'">Now</button>
  <button id=later onclick="${SLOW("const b=document.createElement('button');b.textContent='Check out';document.body.append(b)")}">Later</button><p id=box></p>`;
const PAGES: Record<string, string> = {
  "/late": `<h1>Cart</h1><button id=add onclick="${SLOW("const b=document.createElement('button');b.textContent='Check out';const p=document.createElement('p');p.textContent='1 item in the cart';document.body.append(p,b)")}">Add to cart</button>`,
  ...Object.fromEntries([300, 1_600].map((ms) => [`/plus${ms}`, `<p id=q>1 piece</p><button id=plus onclick="${SLOW("window.n=(window.n||1)+1;q.textContent=window.n+' pieces'", ms, "r.ok")}">+</button>`])),
  "/live": `<p id=q>1 visitor</p><button id=plus onclick="${SLOW("count()")}">+</button><script>let n=1;function count(){q.textContent=++n+' visitors'};setInterval(count,400)</script>`,
  "/toast": `<button id=save onclick="${SLOW("const p=document.createElement('p');p.textContent='Saved';document.body.append(p);setTimeout(()=>p.remove(),700)")}">Save</button>`,
  "/hash": `<style>#tip{display:none}#wrap:hover #tip{display:block}</style><div id=wrap><a id=add href="#" onclick="${SLOW("const b=document.createElement('button');b.textContent='Check out';document.body.append(b)", 300, "r.ok")}">Add</a><p id=tip>Fast delivery</p></div>`,
  "/again": `<form action=/again><button id=send>Send</button></form>`,
  "/clock": CLOCK + BUTTONS,
  "/stream": STREAM + BUTTONS,
  "/still": BUTTONS,
  "/moves": `<div id=news></div><button id=buy onclick="count.textContent='bought '+(window.n=(window.n||0)+1)">Buy</button><br><button id=other onclick="count.textContent='deleted'">Delete</button><p id=count>nothing yet</p>
    <script>addEventListener('pointermove',()=>{const box=buy.getBoundingClientRect();other.style.cssText='position:absolute;left:'+box.left+'px;top:'+box.top+'px';news.style.height='60px'},{once:true})</script>`,
  "/wrapped": `<div aria-label="Account" style="width:300px"><button id=buy style="display:block;width:100%" onclick="count.textContent='bought '+(window.n=(window.n||0)+1)">Buy</button></div><p id=count>nothing yet</p>`,
  "/redrawn": `<div id=shop><button id=buy>Buy</button></div><p id=count>nothing yet</p><script>shop.onclick=()=>{count.textContent='bought '+(window.n=(window.n||0)+1)};
    addEventListener('pointermove',()=>{shop.innerHTML=shop.innerHTML})</script>`,
  ...Object.fromEntries(Object.entries({
    swap: `<img id=pic src="/red.svg"><button id=go onclick="pic.src='/'+(++window.k)+'.svg'">Next</button>`,
    slide: `<div id=strip style="transform:none"><img src="/red.svg"></div><button id=go onclick="strip.style.transform='translateX(-'+(++window.k)*200+'px)'">Next</button>`,
    scroll: `<div id=strip style="width:200px;overflow:auto;white-space:nowrap;scroll-behavior:smooth"><div style="width:3000px;height:80px"></div></div><button id=go onclick="strip.scrollBy(200,0)">Next</button>`,
    tiles: `<div id=map><img src="/red.svg"></div><button id=go onclick="map.innerHTML='<img src=/'+(++window.k)+'.svg>'">Zoom in</button>`,
    colour: `<div id=shirt style="background:red">&nbsp;</div><button id=go onclick="shirt.style.background=++window.k%2?'blue':'red'">Color</button>`,
  }).map(([name, page]) => [`/look-${name}`, `<script>window.k=0</script>${page}`])),
  "/drawn": `<canvas width=300 height=200></canvas><button id=go style="position:absolute;left:20px;top:150px" onclick="document.querySelector('canvas').getContext('2d').fillRect(0,0,40*(window.k=(window.k||0)+1),40)">Zoom in</button>`,
  "/restless": `<div style="width:300px;overflow:hidden"><div id=strip style="transform:none"><img src="/red.svg"></div></div><div id=turns><img src="/red.svg"></div><canvas id=chart width=300 height=120></canvas><canvas width=300 height=120></canvas>
    <div class=field id=field><input id=name></div><button id=dead onfocus="field.setAttribute('class','field left');this.parentElement.setAttribute('class','focused')">Dead</button><script>chart.getContext('2d').fillRect(10,10,80,80);
    let x=0;const move=()=>{strip.style.transform='translateX(-'+(++x%300)+'px)';requestAnimationFrame(move)};move();setInterval(()=>{turns.innerHTML='<img src=/'+x+'.svg>'},900)</script>`,
  "/ripple": `<button id=dead onpointerdown="this.setAttribute('class','big down')" onclick="const s=document.createElement('span');this.append(s);setTimeout(()=>{s.remove();this.setAttribute('class','big')},400)" class=big>Dead</button>`,
  "/never": `<div id=box><img src="/red.svg"></div><button id=hang onclick="box.setAttribute('class','busy');fetch('/hang')">Hang</button>`,
  "/booking": `<form onsubmit="return false"><h3>Deluxe</h3> <h3>room</h3> <label>Time <input name=assignedSlot></label><label>Children <input name=children></label>
    <button id=book type=button onclick="this.after('booked '+(window.n=(window.n||0)+1))">Book</button></form>`,
  "/list": `<p id=count>0 saved</p><ul>${Array.from({ length: 30 }, (_, i) => `<li>Item ${i} <button id=b${i} onclick="window.k=(window.k||0)+1;count.textContent=window.k+' saved'">Save</button></li>`).join("")}</ul>`,
  "/form": `<form action=/form method=get><label>Name <input id=name name=name></label><label>Password <input id=pass type=password></label><label><input id=ok type=checkbox> Agree</label>
    <select id=size><option>Small</option><option>Large</option></select><button id=send>Send</button></form><p>Shown <script>document.write(performance.timeOrigin)</script></p><a id=away href="/slowpage">Away</a>`,
  "/slowpage": `<h1>Arrived</h1>`,
  "/greets": `<button id=go onclick="window.open('/greeting')">Go</button>`,
  "/greeting": `<h1>Come in</h1><script>alert('Welcome')</script>`,
  "/shadow": `<my-card></my-card><script>customElements.define('my-card',class extends HTMLElement{connectedCallback(){const r=this.attachShadow({mode:'open'});r.innerHTML='<button id=in>Inside</button><p>Closed</p>';
    r.querySelector('button').onclick=()=>${SLOW("r.querySelector('p').textContent='Open'")}}})</script>`,
  "/menu": `<style>#sub{display:none}#top:hover #sub{display:block}</style><div id=top>Menu<div id=sub><button>Settings</button></div></div>`,
  "/ask": `<button id=ask onclick="${SLOW("if(confirm('Sure?'))document.title='yes';else document.title='no'")}">Ask</button>`,
};

type Answer = { isError?: boolean; content: Array<{ type: string; text?: string }> };
const said = (answer: Answer) => answer.content.map((part) => part.text ?? "").join("\n");
const NOT_KNOWN = "not known whether it worked";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("what a bot hears after a step on a website, on the real engine", () => {
  let server: Server;
  let base = "";
  let home = "";
  let sockets = "";
  let gate: EgressGate | undefined;
  let spec: BrowserSpawnSpec;
  let runtime: BrowserRuntime;
  const session = `tako-sa-${randomBytes(3).toString("hex")}`;
  const ctx: StepContext = { botId: "bot-e2e", botName: "Ava", threadId: "thread-e2e", generation: "g1", turnId: () => null, record: false };
  const call = (name: string, args: Record<string, unknown> = {}) =>
    runtime.agentRpc(session, spec, "tools/call", { name: `agent_browser_${name}`, arguments: args }, undefined, ctx) as Promise<Answer>;
  const open = async (path: string) => {
    const answer = await call("open", { url: base + path });
    expect(answer.isError, said(answer)).not.toBe(true);
    return answer;
  };
  const click = async (selector: string) => said(await call("click", { selector }));

  beforeAll(async () => {
    if (!enabled) return;
    server = createServer((req, res) => {
      const { pathname, searchParams } = new URL(req.url!, "http://x");
      if (pathname === "/hang") return;
      if (pathname === "/slow") return void setTimeout(() => res.end("x".repeat(300_000)), Number(searchParams.get("ms")));
      const send = () => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); res.end(`<!doctype html><title>${pathname}</title><body>${PAGES[pathname] ?? ""}`); };
      if (pathname === "/slowpage") setTimeout(send, 1_800); else send();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    home = mkdtempSync(join(tmpdir(), "tako-step-answers-"));
    sockets = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "tako-sa-"));
    mkdirSync(join(home, "tmp"), { recursive: true });
    gate = await openGate({ decide: (destination, addresses) => refusalFor(destination, addresses, { host: "desktop", ownPort: () => false, botPort: async () => false, localNetwork: true, allowed: () => false }) });
    const { engine, chrome } = await realBrowser(home);
    const integration = agentBrowserIntegration({
      binaryPath: engine, session, encryptionKey: randomBytes(32).toString("hex"), persistent: false, egressPort: gate.port,
      env: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, AGENT_BROWSER_EXECUTABLE_PATH: chrome },
    });
    spec = { ...integration, env: { ...integration.env, HOME: home, USERPROFILE: home, TMPDIR: join(home, "tmp"), AGENT_BROWSER_SOCKET_DIR: sockets } };
    await prepareBrowserSessionState(engine, session, { env: spec.env, persistent: false });
    runtime = new BrowserRuntime({
      relayCommand, steps: new BrowserSteps({ ports: relayPorts, evidence: null }),
      closeBrowser: (name, value) => closeBrowserSession(value.command, browserRuntimeEnv({ ...value.env, AGENT_BROWSER_SESSION: name })),
    });
  }, 600_000);

  afterAll(async () => {
    if (!enabled) return;
    await closeBrowserSession(spec.command, browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session })).catch(() => false);
    await runtime?.closeAll();
    server?.close();
    await gate?.close();
    await removeTempDir(home);
    await removeTempDir(sockets);
  }, 60_000);

  run("hears of a button the server's answer brings, with a number that works", async () => {
    await open("/late");
    const answer = await click("#add");
    expect(answer).toContain('"1 item in the cart"');
    const ref = /- button "Check out" \[ref=(e\d+)\]/u.exec(answer)?.[1];
    expect(ref).toBeDefined();
    expect((await call("get_text", { selector: `@${ref}` })).isError).not.toBe(true);
  }, 60_000);

  run.each([300, 1_600])("goes on pressing + while the page counts up %s ms after each press", async (ms) => {
    const stops: string[] = [];
    const loops = createBrowserLoops({ stop: ({ cause }) => stops.push(cause) });
    await open(`/plus${ms}`);
    for (let pieces = 2; pieces <= 6; pieces++) {
      const answer = loops.answer("t", "agent_browser_click", { selector: "#plus" }, await call("click", { selector: "#plus" })) as Answer;
      expect(said(answer)).toContain(`is now "${pieces} pieces"`);
    }
    expect(stops).toEqual([]);
  }, 60_000);

  run("goes on pressing a button that adds to a number which also counts up by itself", async () => {
    const stops: string[] = [];
    const loops = createBrowserLoops({ stop: ({ cause }) => stops.push(cause) });
    await open("/live");
    await pause(1_500);
    for (let press = 1; press <= 5; press++) loops.answer("t", "agent_browser_click", { selector: "#plus" }, await call("click", { selector: "#plus" }));
    expect(stops).toEqual([]);
  }, 60_000);

  run("keeps no press for a failure whose message has gone again", async () => {
    await open("/toast");
    for (let press = 1; press <= 5; press++) {
      const answer = await click("#save");
      expect(answer).toContain('"Saved"');
      expect(answer).not.toContain("did nothing");
      await pause(900);
    }
  }, 60_000);

  run("waits past a new # in the address and past what the pointer uncovers", async () => {
    await open("/hash");
    expect(await click("#add")).toMatch(/- button "Check out" \[ref=e\d+\]$/u);
  }, 60_000);

  run.each<[string, string, Record<string, unknown>]>([["/again", "click", { selector: "#send" }], ["/form", "fill", { selector: "#name", text: "Ada" }]])("ends the run when %s takes the same %s again and again", async (path, tool, args) => {
    const stops: string[] = [];
    const loops = createBrowserLoops({ stop: ({ cause }) => stops.push(cause) });
    await open(path);
    for (let step = 1; step <= 5 && !stops.length; step++) loops.answer("t", `agent_browser_${tool}`, args, await call(tool, args));
    expect(stops).toEqual([expect.stringContaining("the same browser step did nothing 3 times")]);
  }, 60_000);

  run.each(["/clock", "/stream"])("tells a press apart from what %s keeps moving by itself", async (path) => {
    await open(path);
    await pause(1_500);
    expect(await click("#dead")).toContain(NOT_KNOWN);
    expect(await click("#now")).toMatch(/Text that appeared on the page: "Opened at once"\.$/u);
    expect(await click("#dead")).toContain(NOT_KNOWN);
    expect(await click("#later")).toMatch(/- button "Check out" \[ref=e\d+\]$/u);
  }, 60_000);

  run.each(["/still", "/clock", "/stream", "/ripple", "/restless"])("ends the run on a button that does nothing on %s", async (path) => {
    const stops: string[] = [];
    const loops = createBrowserLoops({ stop: ({ cause }) => stops.push(cause) });
    await open(path);
    await pause(1_500);
    for (let press = 1; press <= 4; press++) {
      expect(stops).toEqual([]);
      loops.answer("t", "agent_browser_click", { selector: "#dead" }, await call("click", { selector: "#dead" }));
    }
    expect(stops).toEqual(["the same browser step did nothing 3 times"]);
  }, 60_000);

  run.each([["moves another one into its place", "/moves"], ["draws it anew under the pointer", "/redrawn"], ["wraps it in a named box of its size", "/wrapped"]])("presses the button it was given once when the page %s", async (_, path) => {
    await open(path);
    expect(await click("#buy")).toContain('"nothing yet" is now "bought 1"');
  }, 60_000);

  run.each(["swap", "slide", "scroll", "tiles", "colour", "drawn"])("goes on pressing a button that only changes what a page looks like: %s", async (name) => {
    const stops: string[] = [];
    const loops = createBrowserLoops({ stop: ({ cause }) => stops.push(cause) });
    await open(name === "drawn" ? "/drawn" : `/look-${name}`);
    for (let press = 1; press <= 5; press++) {
      const answer = loops.answer("t", "agent_browser_click", { selector: "#go" }, await call("click", { selector: "#go" })) as Answer;
      expect(said(answer)).toContain(name === "drawn" ? NOT_KNOWN : "something looks different");
      expect(said(answer)).not.toContain("did nothing");
    }
    expect(stops).toEqual([]);
  }, 60_000);

  run("presses and finds a button in a form whose fields are named like parts of a page", async () => {
    await open("/booking");
    expect(await click("#book")).toContain("booked 1");
    expect(said(await call("control", { do: "find", wanted: { name: "Book", near: "Deluxe room" }, waitMs: 0, knownQuestion: null }))).toContain('"is":"thing"');
  }, 60_000);

  run("never counts a press whose request the site has not answered yet", async () => {
    const stops: string[] = [];
    const loops = createBrowserLoops({ stop: ({ cause }) => stops.push(cause) });
    await open("/never");
    for (let press = 1; press <= 4; press++) {
      const answer = await call("click", { selector: "#hang" });
      expect(said(answer)).toContain("still loading what this step asked for");
      loops.answer("t", "agent_browser_click", { selector: "#hang" }, answer);
    }
    expect(stops).toEqual([]);
  }, 60_000);

  run("goes through a list on the same answers", async () => {
    await open("/late");
    const listed = said(await call("batch", { steps: [{ do: "click", selector: "#add" }, { do: "click", selector: "text=Check out" }] }));
    expect(listed).toMatch(/1\. click: [\s\S]*"1 item in the cart"[\s\S]*- button "Check out" \[ref=e\d+\]/u);
    expect(listed).toMatch(/2\. click: [\s\S]*not known whether it worked/u);
  }, 60_000);

  run("says what a field, a tick, a choice and the counter of a list are now, never what was typed", async () => {
    await open("/form");
    expect(said(await call("fill", { selector: "#name", text: "Ada" }))).toContain('textbox "Name" is filled now');
    const secret = said(await call("fill", { selector: "#pass", text: "fake-hunter2" }));
    expect(secret).toContain('textbox "Password" is filled now');
    expect(secret).not.toContain("fake-hunter2");
    expect(said(await call("check", { selector: "#ok" }))).toContain('checkbox "Agree" is on now');
    expect(said(await call("select", { selector: "#size", values: ["Large"] }))).toContain('is now "Large"');
    await open("/list");
    expect(await click("#b3")).toContain('"0 saved" is now "1 saved"');
  }, 60_000);

  run("waits for the page a link goes to, and says when the same page loaded again", async () => {
    await open("/form");
    expect(await click("#send")).toMatch(/The page is now .*\/form\?name=/u);
    expect(await click("#send")).toContain("The page loaded again");
    expect(await click("#away")).toMatch(/The page is now .*\/slowpage/u);
  }, 60_000);

  run("goes on at once in a new tab whose page shows an alert while it loads, and hears what it said", async () => {
    await open("/greets");
    const answer = await click("#go");
    expect(answer).toContain('The page showed "Welcome" (an alert) and Tako closed it.');
    expect(answer).toMatch(/The page is now .*\/greeting/u);
  }, 60_000);

  run("sees into web components, menus that open on hover, and a question asked late", async () => {
    const inside = /button "Inside" \[ref=(e\d+)\]/u.exec(said(await open("/shadow")))![1];
    expect(await click(`@${inside}`)).toContain('"Closed" is now "Open"');
    await open("/menu");
    expect(said(await call("hover", { selector: "#top" }))).toContain('- button "Settings" [ref=');
    await open("/ask");
    const asked = await click("#ask");
    expect(asked).toContain('The page asked "Sure?"');
    expect(asked).toContain('title is "no" now');
  }, 60_000);
});
