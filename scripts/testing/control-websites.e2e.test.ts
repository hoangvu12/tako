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
import type { ToolResult } from "../../apps/server/computers/code-mode/script-tool.ts";
import { CONTROL_TOOL, type Step } from "../../apps/server/control/control-tool.ts";
import { createControlTools } from "../../apps/server/control/control-tools.ts";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";
import { realBrowser } from "./real-browser.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
const run = enabled ? it : it.skip;

const TELL = `<script>window.tell=(what)=>{const send=()=>fetch('/did?'+encodeURIComponent(what),{method:'POST'});return send().catch(send)}</script>`;
const PAGES: Record<string, string> = {
  "/shop": `<h1>Mugs</h1><button onclick="fetch('/slow').then(()=>{tell('add');const b=document.createElement('button');b.textContent='Check out';b.onclick=()=>{tell('order');document.body.innerHTML='<h1>Thank you</h1>'};document.body.append(b)})">Add to cart</button>`,
  "/form": `<form onsubmit="event.preventDefault();tell([...new FormData(this)].map((pair)=>pair.join('=')).join('&'));out.textContent='Sent'"><label>First name <input name=first value=Old></label>
    <label>Size <select name=size><option>Small<option value=l>Large</select></label><label>Day <input name=day type=date></label><label>Note <textarea name=note></textarea></label><button>Send</button></form><p id=out></p>`,
  "/redraw": `<ul id=list></ul><script>const items=['Brief','Venue','Invites'].map((name)=>({name,done:false}));const draw=()=>{list.innerHTML=items.map(({name,done})=>'<li><input type=checkbox aria-label="'+name+'"'+(done?' checked':'')+'> '+name).join('');
    list.querySelectorAll('input').forEach((box,at)=>box.onchange=()=>{items[at].done=box.checked;tell(items[at].name);setTimeout(draw,60)})};draw()</script>`,
  "/question": `<button onclick="setTimeout(()=>ask.showModal(),80)">Save</button><button onclick="tell('delete')">Delete all</button><dialog id=ask><p>Tell everyone about it?</p><button onclick="tell('yes');ask.close()">Yes</button><button onclick="tell('no');ask.close()">No</button></dialog>`,
  "/twins": `<table><tr><td>Ada<td><button onclick="tell('Ada')">Remove</button><tr><td>Grace<td><button onclick="tell('Grace')">Remove</button></table>`,
  "/inside": `<my-card></my-card><iframe srcdoc="<button onclick=&quot;parent.tell('framed');this.textContent='Done here'&quot;>In the frame</button>"></iframe><script>customElements.define('my-card',class extends HTMLElement{connectedCallback(){const root=this.attachShadow({mode:'open'});
    root.innerHTML='<button>In the shadow</button><p></p>';root.querySelector('button').onclick=()=>{tell('shadow');root.querySelector('p').textContent='Opened'}}})</script>`,
  "/restyled": `<style>#terms{opacity:0;position:absolute}</style><label for=terms><b>I agree</b></label><input id=terms type=checkbox onchange="tell('agreed '+this.checked);out.textContent=this.checked?'Agreed':'Not agreed'"><p id=out></p>`,
  "/covered": `<button onclick="tell('buy')">Buy</button><div onclick="tell('banner')" style="position:fixed;inset:0;background:#fff">Our cookies</div>`,
  "/moving": `<button style="position:absolute;left:20px;top:20px" onclick="tell('right')">Go on</button><button style="position:absolute;left:400px;top:20px" onclick="tell('wrong')">Wipe</button>
    <script>addEventListener('mousemove',()=>{const [one,other]=document.querySelectorAll('button');if(!window.swapped){window.swapped=true;[one.style.left,other.style.left]=[other.style.left,one.style.left]}},true)</script>`,
  "/confirm": `<button onclick="tell(confirm('Really empty the bin?')?'emptied':'kept');out.textContent=Math.random()">Empty the bin</button><p id=out></p>`,
  "/icons": `<div style="display:flex;gap:40px"><span>Volume</span><button onclick="tell('volume')"><svg width=20 height=20></svg></button><span>Brightness</span><button onclick="tell('brightness')"><svg width=20 height=20></svg></button></div>`,
  "/drawn": `<canvas id=board width=400 height=200 style="position:absolute;left:0;top:0" onclick="tell(event.offsetX>200?'right half':'left half')"></canvas>`,
  "/secret": `<label>Password <input type=password></label>`,
  "/reused": `<ul id=list></ul><script>let names=['Ada','Bob','Cleo'];list.innerHTML=names.map(()=>'<li><span></span> <button>Remove</button>').join('');const draw=()=>[...list.children].forEach((row,at)=>{row.hidden=!names[at];row.firstChild.textContent=names[at]||'';row.lastChild.onclick=()=>{tell(names[at]);names.splice(at,1);draw()}});draw()</script>`,
  "/grabbed": `<button onpointerdown="tell('sent');cover.hidden=false;setTimeout(()=>cover.hidden=true,150)">Send money</button><div id=cover hidden style="position:fixed;inset:0;background:#fff">Sending</div>`,
  "/unnamed": `<div onclick="tell('paid')" style="position:absolute;left:0;top:0;width:300px;height:200px">Pay</div>`,
  "/nested": `<div role=button aria-label="Open Ada" style="width:300px;padding:20px;text-align:center" onclick="tell('open')"><button onclick="event.stopPropagation();tell('delete')">Delete</button></div>`,
  "/behind": `<button onclick="ask.showModal()">Save</button><button onclick="tell('went on')">Continue</button><dialog id=ask><p>This deletes 12 older versions.</p><button onclick="tell('deleted')">Continue</button></dialog>`,
  "/stacked": `<dialog id=upper><p>Really delete the account?</p><button onclick="tell('kept');upper.close()">Keep it</button></dialog><button onclick="low.showModal()">Settings</button><dialog id=low><button onclick="upper.showModal()">Leave</button></dialog>`,
  "/unseen": `<button onclick="tell('bought')">Buy</button><div role=dialog aria-modal=true style="position:fixed;inset:0;opacity:0;pointer-events:none">Menu</div>`,
  "/sliding": `<button style="position:absolute;left:20px;top:20px" onclick="tell('right')">Go</button><iframe id=ad style="position:absolute;left:500px;top:0;width:200px;height:100px;border:0" srcdoc="<button style='width:180px;height:80px' onclick=&quot;parent.tell('ad')&quot;>Buy now</button>"></iframe><script>addEventListener('mousemove',()=>ad.style.left='0px')</script>`,
  "/jumping": `<label>Search <input id=one onfocus="setTimeout(()=>two.focus(),0)"></label><label>Broadcast <input id=two oninput="tell(this.value)"></label>`,
  "/recycled": `<div id=box style="height:200px;overflow:auto;position:relative"><div style="height:4000px"></div></div><script>const rows=[...Array(9)].map(()=>{const row=document.createElement('div');row.style.cssText='position:absolute;height:40px';row.innerHTML='<span></span> <button>Delete</button>';box.append(row);return row});
    const draw=()=>{const first=Math.floor(box.scrollTop/40);rows.forEach((row,at)=>{const mail='Mail '+(first+at+1);row.style.top=(first+at)*40+'px';row.firstChild.textContent=mail;row.lastChild.onclick=()=>tell(mail)})};box.onscroll=draw;draw()</script>`,
  "/old": `<script>Array.prototype.toJSON=function(){return 'broken'}</script><button onclick="tell('old')">Go</button>`,
  "/owners": `<ul><li>Joann <button onclick="tell('Joann')">Remove</button><li>Grace (owner)</ul><p>Unpaid, 1,250</p>`,
  "/upload": `<label><span role=button onclick="tell('asked')">Upload</span><input type=file hidden onclick="tell('went on');event.preventDefault()"></label>`,
  "/many": `<ul id=list></ul><script>list.innerHTML=[...Array(5000)].map((_,at)=>'<li>Mail '+(at+1)+' <button onclick="tell(this.parentElement.firstChild.data.trim())">Delete</button>').join('')</script>`,
  "/dead": `<button>Nothing</button>`,
};

describe("the one tool on websites, on the real browser", () => {
  let server: Server, base = "", home = "", sockets = "", gate: EgressGate | undefined, spec: BrowserSpawnSpec, runtime: BrowserRuntime;
  let did: string[] = [];
  const session = `tako-ct-${randomBytes(3).toString("hex")}`;
  const ctx: StepContext = { botId: "bot-e2e", botName: "Ava", threadId: "thread-e2e", generation: "g1", turnId: () => null, record: false };
  const tools = createControlTools<{ threadId: string }>({
    isOn: () => true,
    browser: async (_turn, name, args) => await runtime.agentRpc(session, spec, "tools/call", { name, arguments: args }, undefined, ctx) as ToolResult,
  });
  const control = async (...steps: Step[]): Promise<{ said: string; isError: boolean; hasPicture: boolean }> => {
    const result = await tools.call({ threadId: ctx.threadId }, CONTROL_TOOL, { steps }, new AbortController().signal);
    if (result.content.some((part) => part.type === "text" && part.text.includes("net::ERR_ABORTED"))) return control(...steps);
    return { said: result.content.map((part) => part.type === "text" ? part.text : "").join("\n"), isError: result.isError === true, hasPicture: result.content.some((part) => part.type === "image") };
  };
  const open = (path: string): Step => ({ do: "open", url: base + path });
  const numberOf = (said: string, line: RegExp) => Number(said.split("\n").find((one) => line.test(one))!.split(" ")[0]);

  beforeAll(async () => {
    if (!enabled) return;
    server = createServer((req, res) => {
      const { pathname, search } = new URL(req.url!, "http://x");
      if (pathname === "/did") { did.push(decodeURIComponent(search.slice(1))); return void res.end(); }
      if (pathname === "/slow") return void setTimeout(() => res.end("ok"), 300);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(`<!doctype html><html lang=en><title>${pathname}</title><body>${TELL}${PAGES[pathname] ?? ""}`);
    });
    server.keepAliveTimeout = 120_000;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    home = mkdtempSync(join(tmpdir(), "tako-control-"));
    sockets = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "tako-ct-"));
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

  const job = (name: string, work: () => Promise<void>) => run(name, async () => { did = []; await work(); }, 60_000);

  job("starts the browser by itself, waits for a button that comes late, and orders once", async () => {
    const { said, isError } = await control(open("/shop"), { do: "press", name: "Add to cart" }, { do: "press", name: "Check out" });
    expect(isError, said).toBe(false);
    expect(said).toContain("Thank you");
    await expect.poll(() => did).toEqual(["add", "order"]);
  });

  job("fills in, chooses and sends a form", async () => {
    const { said } = await control(open("/form"), { do: "type", name: "first name", text: "Ines" }, { do: "choose", name: "Size", text: "Large" }, { do: "type", name: "Day", text: "2026-12-31" },
      { do: "type", name: "Note", text: "one\ntwo" }, { do: "press", name: "Send" }, { do: "wait", text: "Sent" });
    await expect.poll(() => did, { message: said }).toEqual(["first=Ines&size=l&day=2026-12-31&note=one\ntwo"]);
  });

  job("says which options a list has when the asked one is not there", async () => {
    const { said, isError } = await control(open("/form"), { do: "choose", name: "Size", text: "Huge" });
    expect(isError).toBe(true);
    expect(said).toContain('it has "Small", "Large"');
  });

  job("goes on when the page redraws its list under the press", async () => {
    await control(open("/redraw"), { do: "press", name: "Brief" }, { do: "press", name: "Venue" }, { do: "press", name: "Invites" });
    await expect.poll(() => did).toEqual(["Brief", "Venue", "Invites"]);
  });

  job("stops at a question that was not there before, and answers it when told to", async () => {
    const { said } = await control(open("/question"), { do: "press", name: "Save" }, { do: "press", name: "Delete all" });
    expect(said).toContain("Stopped at a question that was not there before. Not run: the last 1 step.");
    expect(said).toContain("Question open now: Tell everyone about it?");
    expect(did).toEqual([]);
    await control({ do: "press", name: "No" });
    await expect.poll(() => did).toEqual(["no"]);
  });

  job("asks which one when two things have the same name, and takes the one beside the text", async () => {
    const { said } = await control(open("/twins"), { do: "press", name: "Remove" });
    expect(said).toContain("2 things have exactly this name");
    expect(did).toEqual([]);
    await control({ do: "press", name: "Remove", near: "Grace" });
    await expect.poll(() => did).toEqual(["Grace"]);
  });

  job("works inside a frame and a shadow root", async () => {
    const { said } = await control(open("/inside"), { do: "press", name: "In the shadow" }, { do: "press", name: "In the frame" });
    await expect.poll(() => did, { message: said }).toEqual(["shadow", "framed"]);
    expect(said).toContain("Opened");
  });

  job("ticks a checkbox that is hidden behind its own label", async () => {
    const { said } = await control(open("/restyled"), { do: "press", name: "I agree" });
    await expect.poll(() => did, { message: said }).toEqual(["agreed true"]);
  });

  job("does not press what lies over the button", async () => {
    const { said, isError } = await control(open("/covered"), { do: "press", name: "Buy" });
    expect(isError).toBe(true);
    expect(said).toContain("Our cookies");
    expect(did).toEqual([]);
  });

  job("never presses the button that slides under the mouse", async () => {
    await control(open("/moving"), { do: "press", name: "Go on" });
    expect(did).not.toContain("wrong");
  });

  job("answers a page's own question with Cancel unless the step says OK", async () => {
    const { said } = await control(open("/confirm"), { do: "press", name: "Empty the bin" });
    expect(said).toContain("Really empty the bin?");
    await expect.poll(() => did).toEqual(["kept"]);
    const after = await control({ do: "press", name: "Empty the bin", dialog: "accept" });
    await expect.poll(() => did, { message: after.said }).toEqual(["kept", "emptied"]);
  });

  job("presses a thing without a name by its number, and not after the page is another one", async () => {
    const { said } = await control(open("/icons")), number = numberOf(said, /no name, beside "right of Brightness/u);
    await control({ do: "press", number });
    await expect.poll(() => did).toEqual(["brightness"]);
    const later = await control(open("/icons"), { do: "press", number });
    expect(later.said).toContain("that number is out of date");
    await expect.poll(() => did).toEqual(["brightness"]);
  });

  job("gives a picture of what is only drawn, and presses a place in it", async () => {
    expect((await control(open("/drawn"))).hasPicture).toBe(true);
    await control({ do: "press", x: 300, y: 100 });
    await expect.poll(() => did).toEqual(["right half"]);
  });

  job("does not show what stands in a password field", async () => {
    const { said } = await control(open("/secret"), { do: "type", name: "Password", text: "hunter-2-long" });
    expect(said).not.toContain("hunter-2-long");
    expect(said).toContain("filled in, not shown");
  });

  job("presses nothing in a row that took the place of the one it listed", async () => {
    const { said } = await control(open("/reused")), number = numberOf(said, /^\d+ .*Bob/);
    const after = await control({ do: "press", name: "Remove", near: "Ada" }, { do: "press", number });
    await expect.poll(() => did, { message: after.said }).toEqual(["Ada"]);
    expect(after.isError).toBe(true);
  });

  job("does not press again when the first press already began to work", async () => {
    await control(open("/grabbed"), { do: "press", name: "Send money" });
    await expect.poll(() => did).toEqual(["sent"]);
  });

  job("presses the thing it names and not a button inside it", async () => {
    const { said } = await control(open("/nested"), { do: "press", name: "Open Ada" });
    await expect.poll(() => did, { message: said }).toEqual(["open"]);
  });

  job("deletes the mail it was told to when the list reuses its rows while it scrolls", async () => {
    const { said } = await control(open("/recycled"), { do: "press", name: "Delete", near: "Mail 8" });
    await expect.poll(() => did, { message: said }).toEqual(["Mail 8"]);
  });

  job("takes no neighbour's button and no longer word for what it was told", async () => {
    await control(open("/owners"));
    for (const near of ["Grace (owner)", "Ann"]) expect((await control({ do: "press", name: "Remove", near })).isError).toBe(true);
    for (const text of ["Paid", "250"]) expect((await control({ do: "wait", text, seconds: 0.2 })).isError).toBe(true);
    expect(did).toEqual([]);
  });

  job("lets a button inside a label do all it does, once", async () => {
    await control(open("/upload"), { do: "press", name: "Upload" });
    await expect.poll(() => did).toEqual(["asked", "went on"]);
  });

  job("finds one row among five thousand", async () => {
    const { said } = await control(open("/many"), { do: "press", name: "Delete", near: "Mail 4000" });
    await expect.poll(() => did, { message: said }).toEqual(["Mail 4000"]);
  });

  job("works on a page that changes how lists are written out", async () => {
    const { said } = await control(open("/old"), { do: "press", name: "Go" });
    await expect.poll(() => did, { message: said }).toEqual(["old"]);
  });

  job("does not take a button of a new question for the one behind it", async () => {
    const { said } = await control(open("/behind"), { do: "press", name: "Save" }, { do: "press", name: "Continue" });
    expect(said).toContain("Question open now: This deletes 12 older versions.");
    expect(did).toEqual([]);
  });

  job("answers the question that lies on top, and passes one nobody can see", async () => {
    const { said } = await control(open("/stacked"), { do: "press", name: "Settings" }, { do: "press", name: "Leave" }, { do: "press", name: "Keep it" });
    await control(open("/unseen"), { do: "press", name: "Buy" });
    await expect.poll(() => did, { message: said }).toEqual(["kept", "bought"]);
  });

  job("presses no advert that slides under the mouse, and types into no other field", async () => {
    await control(open("/sliding"), { do: "press", name: "Go" });
    expect((await control(open("/jumping"), { do: "type", name: "Search", text: "private" })).said).toContain("the cursor jumped");
    expect(did).toEqual([]);
  });

  job("neither presses nor types blindly at a place that holds something else", async () => {
    expect((await control(open("/unnamed"), { do: "press", name: "Cancel", x: 100, y: 100 })).isError).toBe(true);
    expect((await control({ do: "type", x: 100, y: 100, text: "Ada" })).said).toContain("nothing can be typed at that place");
    expect(did).toEqual([]);
  });

  job("says that it does not know when nothing answered a press", async () => {
    expect((await control(open("/dead"), { do: "press", name: "Nothing" })).said).toContain("not known, no change was seen after it");
  });

  job("runs a script with loops over the same steps", async () => {
    const { said } = await control(open("/twins"), { do: "script", text: `for (const name of ["Ada", "Grace"]) await press("Remove", { near: name }); return (await list()).length;` });
    await expect.poll(() => did, { message: said }).toEqual(["Ada", "Grace"]);
    expect(said).toContain("Returned: 2");
  });
});
