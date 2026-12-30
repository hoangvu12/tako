import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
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
import { createControlTools, type ControlTurn } from "../../apps/server/control/control-tools.ts";
import { createJobStore } from "../../apps/server/control/jobs/job-store.ts";
import { createKnownJobs } from "../../apps/server/control/jobs/known-jobs.ts";
import { PAY_ALONE_IN_A_LIST, PURCHASE_REFUSAL } from "../../apps/server/purchase-gate.ts";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";
import { realBrowser } from "./real-browser.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
const run = enabled ? it : it.skip;

const TELL = `<script>window.tell=(what)=>{const send=(tries)=>fetch('/did?'+encodeURIComponent(what),{method:'POST'}).catch((error)=>{if(!tries)throw error;return new Promise((next)=>setTimeout(next,50)).then(()=>send(tries-1))});return send(5)}</script>`;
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
  "/word": `<label>Name <input></label><label>Geheimwort <input type=password oninput="document.body.innerHTML='<h1>Welcome</h1>'"></label>`,
  "/reused": `<ul id=list></ul><script>let names=['Ada','Bob','Cleo'];list.innerHTML=names.map(()=>'<li><span></span> <button>Remove</button>').join('');const draw=()=>[...list.children].forEach((row,at)=>{row.hidden=!names[at];row.firstChild.textContent=names[at]||'';row.lastChild.onclick=()=>{tell(names[at]);names.splice(at,1);draw()}});draw()</script>`,
  "/grabbed": `<button onpointerdown="tell('sent');cover.hidden=false;setTimeout(()=>cover.hidden=true,150)">Send money</button><div id=cover hidden style="position:fixed;inset:0;background:#fff">Sending</div>`,
  "/extras": `<select id=toppings multiple onchange="tell([...this.selectedOptions].map((one)=>one.text).join())"><option>Olives<option>Ham<option>Basil</select><p id=row oncontextmenu="event.preventDefault();tell('menu')">Pizza</p><button onclick="out.textContent='Order placed'">Order</button><p id=out></p><div id=long></div><script>long.innerHTML=[...Array(500)].map((_,at)=>'<p>Line '+(at+1)+' of the long text</p>').join('')</script>`,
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
  "/opens": `<a href="/opened?link" target=_blank>Read more</a><button onclick="window.open('/opened?window')">Compare</button>`,
  "/opened": `<h1>The other page</h1><button onclick="tell('there from the '+location.search.slice(1))">Go on</button>`,
  "/dead": `<button>Nothing</button>`,
  "/house": `<meta property="og:site_name" content="Game house"><div style="display:flex;gap:40px"><h1>Games</h1><span id=tools style="display:flex;gap:40px"></span><p id=who></p></div><div id=main></div><script>
    const show=(html)=>{main.innerHTML=html},add=(name,run,to=main)=>{const one=document.createElement('button');one.innerHTML=name;one.onclick=run;to.append(one)};
    let account=change==='signed-in'?'Marlin 2':'Kestrel';const accounts=['Kestrel','Marlin','Marlin 2','Osprey'],games=['Comet Run','Star Harbor','Star Harbor Demo'];
    const me=()=>{who.textContent='Signed in as '+account},library=()=>{show('<h2>Library</h2>');for(const game of games)add(game,()=>page(game))};
    const page=(game)=>{show('<h2>'+game+'</h2><p>'+(1000+Math.floor(Math.random()*999))+' play now</p>');add(change==='start'?'Start':'Play',()=>{tell(game+' as '+account);show('<p>Now playing '+game+'</p>')});
      if(change==='question')main.insertAdjacentHTML('beforeend','<dialog id=ask><p>Share this with friends?</p><button onclick="ask.close()">Keep it private</button></dialog>'),setTimeout(()=>ask.showModal(),60)};
    const pick=()=>{show('<h2>Choose an account</h2>');for(const one of accounts)add(one,()=>change==='locked'?show('<h2>'+one+' is signed out</h2><label>Password <input type=password></label>'):(account=one,me(),library()))};
    const face=()=>{show('');add('Switch account',pick);add('Friends',()=>tell('friends'))},gear=()=>{show('');add('Clear everything',()=>tell('cleared'))};
    const icons=[['<svg width=20 height=20><circle cx=10 cy=10 r=8 /></svg>',face],['<svg width=20 height=20><path d="M2 2h16v16z"/></svg>',gear]];if(change==='swap')icons.reverse();if(change==='order'){accounts.reverse();games.reverse()}
    for(const [icon,run] of icons)add(icon,run,tools);me();library();if(change==='banner')main.insertAdjacentHTML('afterbegin','<p>Give to the fund today</p>')</script>`,
  "/people": `<ul id=list></ul><script>for(const name of (change||"Ada,Bob").split(",")){const row=document.createElement("li");row.innerHTML="<span>"+name+"</span> <button><svg width=20 height=20><path d='M2 2l16 16'/></svg></button>";row.lastChild.onclick=()=>{tell(name);row.remove()};list.append(row)}</script>`,
  "/news": `<button onclick="tell('subscribed');out.textContent='You are on the list'">Subscribe</button><p id=out></p>`,
  "/blind": `<div id=main></div><button onclick="tell('ordered '+item);out.textContent='Order placed'">Order</button><p id=out></p><script>let item='';for(const one of ['Mug','Plate']){const b=document.createElement('button');b.textContent=one;b.onclick=()=>{item=one;out.textContent='Chosen'};main.append(b)}</script>`,
  "/gift": `<label><input type=checkbox id=gift> Gift wrap</label><button onclick="tell(gift.checked?'wrapped':'bare');out.textContent='Order placed'">Order</button><p id=out></p><script>gift.checked=change==='ticked'</script>`,
  "/draft": `<button onclick="q.textContent=change||'Save the draft?';ask.showModal()">Save</button><p id=out></p><dialog id=ask><p id=q></p><button onclick="tell('yes');ask.close();out.textContent='Saved'">Yes</button></dialog>`,
  "/pin": `<div id=pad></div><p id=out></p><script>for(const one of '1234567890'){const b=document.createElement('button');b.textContent=one;b.onclick=()=>out.textContent+='*';pad.append(b)}</script>`,
  "/table": `<label>Quantity <input id=quantity></label><label>Table <input id=table></label><button onclick="tell(quantity.value+' to '+table.value);out.textContent='Order placed'">Order</button><p id=out></p>`,
  "/pay": `<p id=sum></p><label>Amount <input id=amount></label><label>Note <input id=note></label><button onclick="tell('paid '+amount.value+' '+note.value);out.textContent='Paid'">Pay</button><p id=out></p><script>sum.textContent='Open amount: $'+(change||'1,240.50')</script>`,
  "/sign-in": `<label>Name <input id=name></label><label>Password <input id=word type=password></label><button onclick="document.body.innerHTML='<h1>Welcome</h1>'">Sign in</button>`,
};

describe("the one tool on websites, on the real browser", () => {
  let server: Server, base = "", home = "", sockets = "", gate: EgressGate | undefined, spec: BrowserSpawnSpec, runtime: BrowserRuntime;
  let did: string[] = [];
  const session = `tako-ct-${randomBytes(3).toString("hex")}`;
  const ctx: StepContext = { botId: "bot-e2e", botName: "Ava", threadId: "thread-e2e", generation: "g1", turnId: () => null, record: false };
  const folder = mkdtempSync(join(tmpdir(), "tako-jobs-")), jobs = createKnownJobs(createJobStore(() => folder), () => undefined), lines: string[] = [];
  let request = { id: "r1", text: "" }, change = "", takenAfter = Infinity, isRoutine = false, whyNotPaid = "";
  const tools = createControlTools<ControlTurn>({
    isOn: () => true, isWithoutAi: () => isRoutine, goToOneOf() {}, hasBrowser: () => true, computer: async () => { throw new Error("there is no program here"); }, jobs, request: () => request, place: () => ({ computerId: "studio", computerName: "Studio PC", system: "linux" }), told: (_turn, what, { title }) => { lines.push(`${what} ${title}`); },
    browser: async (turn, name, args) => whyNotPaid && args.do === "press" ? { content: [{ type: "text", text: whyNotPaid }], isError: true } : did.length >= takenAfter ? { content: [{ type: "text", text: "The person has the browser, so this call did not run." }], isError: true, endsScript: true } : await runtime.agentRpc(session, spec, "tools/call", { name, arguments: args }, undefined, { ...ctx, threadId: turn.threadId }) as ToolResult,
  });
  const control = (...steps: Step[]) => give({ steps });
  const give = async (asked: Record<string, unknown>): Promise<{ said: string; isError: boolean; hasPicture: boolean }> => {
    const result = await tools.call(ctx, CONTROL_TOOL, asked, new AbortController().signal);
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
      res.end(`<!doctype html><html lang=en><title>${pathname}</title><body>${TELL}<script>const change=${JSON.stringify(change)}</script>${PAGES[pathname] ?? ""}`);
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

  const job = (name: string, work: () => Promise<void>) => run(name, async () => { did = []; takenAfter = Infinity; isRoutine = false; await work(); }, 60_000);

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

  for (const [name, how] of [["Read more", "link"], ["Compare", "window"]] as const) job(`goes on in the tab a ${how} opened`, async () => {
    const { said, isError } = await control(open("/opens"), { do: "press", name }, { do: "press", name: "Go on" });
    expect(isError, said).toBe(false);
    expect((await control({ do: "read" })).said).toContain("The other page");
    await expect.poll(() => did).toEqual([`there from the ${how}`]);
  });

  job("leaves the page of another chat alone", async () => {
    const other = async (step: Step) => (await tools.call({ ...ctx, threadId: "other-e2e" }, CONTROL_TOOL, { steps: [step] }, new AbortController().signal)).content.map((part) => part.type === "text" ? part.text : "").join("\n");
    await control(open("/opens"), { do: "press", name: "Compare" });
    expect(await other(open("/shop"))).toContain("Mugs");
    expect((await control({ do: "read" })).said).toContain("The other page");
    expect(await other({ do: "read" })).toContain("Mugs");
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

  job("says what it typed, and never what went into a password field, not even into one that is gone right after", async () => {
    const { said } = await control(open("/word"), { do: "type", name: "Name", text: "ada" }, { do: "type", name: "Geheimwort", text: "hunter-3-long" });
    expect(said).toContain('typed "ada"');
    expect(said).toContain("Welcome");
    expect(said).not.toContain("hunter-3-long");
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

  const press = (name: string): Step => ({ do: "press", name });
  const fresh = (text = "") => { did = []; request = { id: randomBytes(4).toString("hex"), text }; };
  const START = "Start a game with an account", start = { name: "start-a-game-with-an-account" };
  async function learnGame(): Promise<void> {
    for (const { id } of jobs.list("bot-e2e")) jobs.remove("bot-e2e", id);
    change = ""; fresh("Start Star Harbor with the account Marlin 2");
    const { said } = await control(open("/house")), face = numberOf(said, /no name/u);
    const done = await give({ steps: [{ do: "press", number: face }, press("Switch account"), press("Marlin 2"), press("Star Harbor"), press("Play")], learn: { title: START, lists: 2, changes: { account: "Marlin 2", game: "Star Harbor" } } });
    expect(done.said).toContain("Saved as the job");
    expect(did).toEqual(["Star Harbor as Marlin 2"]);
  }
  const play = (account = "Marlin 2", game = "Star Harbor") => { fresh(`Start ${game} with ${account}`); return give({ job: { ...start, fill: { account, game } } }); };

  for (const [what, account, game] of [["", "Marlin 2", "Star Harbor"], ["swap", "Marlin 2", "Star Harbor"], ["signed-in", "Marlin 2", "Star Harbor"], ["order", "Marlin 2", "Star Harbor"], ["banner", "Marlin 2", "Star Harbor"], ["another account and game", "Osprey", "Comet Run"]] as const)
    run(`does a job it learned by itself${what && `: ${what}`}`, async () => {
      await learnGame();
      change = what;
      const { said, isError } = await play(account, game);
      expect(isError, said).toBe(false);
      expect(said).not.toContain("The job stopped");
      expect(said.split("\n")[0]).toBe(`Job: "${START}"`);
      await expect.poll(() => did, { message: said }).toEqual([`${game} as ${account}`]);
      const [known, ...others] = jobs.list("bot-e2e");
      expect(others).toEqual([]);
      expect(known).toMatchObject({ title: START, where: "Game house", isReadyForRoutines: true, ways: [{ workedOn: [{ computer: "Studio PC", system: "linux", times: 2 }] }] });
      expect(known!.ways[0]!.steps[1]).toMatchObject({ do: "press", kind: "button", nameless: { at: "top-left", rightOf: ["Games"] } });
      expect(lines.slice(-2)).toEqual([`learned ${START}`, `used ${START}`]);
    }, 60_000);

  for (const [what, why] of [["locked", "should show and does not"], ["start", "nothing with exactly this name"], ["question", "Share this with friends?"]] as const)
    run(`stops a job it learned where something is not as it was: ${what}`, async () => {
      await learnGame();
      change = what;
      const { said } = await play();
      expect(said).toContain("The job stopped at step ");
      expect(said).toContain(why);
      expect(did, said).toEqual([]);
      expect(jobs.list("bot-e2e")).toMatchObject([{ isReadyForRoutines: false, stoppedLastTime: { system: "website", step: Number(/The job stopped at step (\d+)/u.exec(said)![1]) } }]);
      change = "";
      await play();
      expect(jobs.list("bot-e2e")[0]!.stoppedLastTime).toBeUndefined();
    }, 60_000);

  run("starts no saved job twice for one request, and none with something left open", async () => {
    await learnGame();
    fresh();
    expect((await give({ job: { ...start, fill: { account: "Osprey" } } })).said).toContain('fill in "game"');
    expect(did).toEqual([]);
    await play();
    const again = await give({ job: { ...start, fill: { account: "Marlin 2", game: "Star Harbor" } } });
    expect(again.isError).toBe(true);
    expect(did).toEqual(["Star Harbor as Marlin 2"]);
    await give({ job: { ...start, fill: { account: "Marlin 2", game: "Star Harbor" }, again: true } });
    expect(did).toHaveLength(2);
  }, 60_000);

  run("presses the nameless button of the person it was told, and of nobody else", async () => {
    change = ""; fresh("Remove Ada from the list");
    const { said } = await control(open("/people")), of = numberOf(said, /^\d+ button.*Ada/u);
    const learned = await give({ steps: [{ do: "press", number: of }], learn: { title: "Remove Ada from the list", lists: 2, changes: { person: "Ada" } } });
    expect(learned.said).toContain("Saved as the job");
    expect(jobs.view("bot-e2e", "remove-person-from-the-list")!.title).toBe("Remove person from the list");
    expect(jobs.view("bot-e2e", "remove-person-from-the-list")!.ways[0]!.steps.at(-1)!.nameless).toMatchObject({ inRow: [{ blank: "person" }] });
    did = []; change = "Bob"; fresh();
    expect((await give({ job: { name: "remove-person-from-the-list", fill: { person: "Ada" } } })).said).toContain("The job stopped at step ");
    expect(did).toEqual([]);
    change = ""; fresh();
    await give({ job: { name: "remove-person-from-the-list", fill: { person: "Bob" } } });
    await expect.poll(() => did).toEqual(["Bob"]);
  }, 60_000);

  run("asks for a name for what the request named and a step used", async () => {
    change = ""; fresh("Start Comet Run");
    const { said } = await give({ steps: [open("/house"), press("Comet Run"), press("Play")], learn: { title: "Start a game", lists: 1 } });
    expect(said).toContain("was not saved");
    expect(said).toContain('"Comet Run"');
    expect((await give({ learn: { title: "Start a game", lists: 1, changes: { game: "Comet Run" } } })).said).toContain('Saved as the job "start-a-game"');
  }, 60_000);

  run("reads an amount from the page each time and saves neither it nor what was typed", async () => {
    change = ""; fresh("Pay what is open, with the note June rent");
    const learned = await give({ steps: [open("/pay"), { do: "type", name: "Amount", text: "1240.50" }, { do: "type", name: "Note", text: "June rent" }, press("Pay")], learn: { title: "Pay the open amount", lists: 1, changes: { note: "June rent" } } });
    expect(learned.said).toContain("Saved as the job");
    expect(did).toEqual(["paid 1240.50 June rent"]);
    expect(readFileSync(join(folder, "jobs", "pay-the-open-amount.json"), "utf8")).not.toMatch(/1240|1,240|June/u);
    change = "87.20"; fresh();
    const { said } = await give({ job: { name: "pay-the-open-amount", fill: { note: "July rent" } } });
    expect(did, said).toEqual(["paid 87.20 July rent"]);
  }, 60_000);

  run("keeps no password in a saved job", async () => {
    fresh("Sign in");
    await give({ steps: [open("/sign-in"), { do: "type", name: "Name", text: "ada" }, { do: "type", name: "Password", text: "correct horse" }, press("Sign in")], learn: { title: "Sign in", lists: 1, changes: { name: "ada", password: "correct horse" } } });
    const [saved] = readdirSync(join(folder, "jobs")).filter((name) => name.startsWith("sign-in"));
    expect(readFileSync(join(folder, "jobs", saved!), "utf8")).not.toMatch(/correct|horse|ada/u);
    fresh();
    const { said } = await give({ job: { name: "sign-in", fill: { name: "ada", password: "battery staple" } } });
    expect(said).toContain("ada");
    expect(said).not.toContain("battery staple");
  }, 60_000);

  const today = async (name: string, args: Record<string, unknown>) => {
    tools.usedOther(ctx, name, true);
    const { content } = await runtime.agentRpc(session, spec, "tools/call", { name, arguments: args }, undefined, ctx) as ToolResult;
    return content.map((part) => part.type === "text" ? part.text : "").join("\n");
  };

  job("lets a routine do only a job that went through twice, and stops its script when something is not as it was", async () => {
    const news = { job: { name: "get-the-news" } };
    const raw = (asked: Record<string, unknown>) => tools.call(ctx, CONTROL_TOOL, asked, new AbortController().signal);
    request = { id: "routine-1", text: "Get me the news" };
    expect((await give({ steps: [open("/news"), press("Subscribe")], learn: { title: "Get the news", lists: 1 } })).said).toContain("Saved as the job");
    did = [];
    isRoutine = true;
    for (const refused of [{ steps: [open("/news")] }, { job: {} }, { job: { name: "get-the-news", again: true } }]) expect(await raw(refused)).toMatchObject({ isError: true, endsScript: true });
    request = { id: "routine-2", text: "" };
    expect(await raw(news)).toMatchObject({ isError: true, endsScript: true });
    expect(did).toEqual([]);
    isRoutine = false;
    expect((await give(news)).isError).toBe(false);
    isRoutine = true;
    request = { id: "routine-3", text: "" };
    lines.length = 0;
    expect((await raw(news)).endsScript).toBeUndefined();
    expect(did).toEqual(["subscribed", "subscribed"]);
    expect(lines).toEqual([]);
    takenAfter = 0;
    request = { id: "routine-4", text: "" };
    expect(await raw(news)).toMatchObject({ isError: true, endsScript: true });
  });

  job("says what was done before the person took the browser over", async () => {
    await control(open("/twins"));
    takenAfter = 1;
    const { said, isError } = await control({ do: "press", name: "Remove", near: "Ada" }, { do: "press", name: "Remove", near: "Grace" });
    expect(isError).toBe(true);
    expect(said).toMatch(/1 press "Remove" near "Ada": /u);
    expect(said).toContain("The person has the browser");
    expect(did).toEqual(["Ada"]);
  });

  job("does a job later that could not start because the browser was taken", async () => {
    request = { id: "news-1", text: "Subscribe me to the news" };
    expect((await give({ steps: [open("/news"), press("Subscribe")], learn: { title: "Subscribe to the news", lists: 1 } })).said).toContain("Saved as the job");
    did = [];
    request = { id: "news-2", text: "Subscribe me to the news" };
    takenAfter = 0;
    expect((await give({ job: { name: "subscribe-to-the-news" } })).isError).toBe(true);
    takenAfter = Infinity;
    expect((await give({ job: { name: "subscribe-to-the-news" } })).said).toContain("You are on the list");
    expect((await give({ job: { name: "subscribe-to-the-news" } })).said).toContain("already done or started");
    expect(did).toEqual(["subscribed"]);
  });

  job("leaves today's tools for what its steps cannot do", async () => {
    const { tools: listed } = tools.browserTools(await runtime.agentRpc(session, spec, "tools/list", undefined, undefined, ctx)) as { tools: Array<{ name: string }> };
    const names = listed.map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining([CONTROL_TOOL, "agent_browser_eval", "agent_browser_read", "agent_browser_snapshot", "agent_browser_click", "agent_browser_select", "agent_browser_upload"]));
    expect(names).not.toContain("agent_browser_fill");
    await control(open("/extras"));
    await today("agent_browser_select", { selector: "#toppings", values: ["Olives", "Basil"] });
    await today("agent_browser_click", { selector: "#row", button: "right" });
    expect(await today("agent_browser_eval", { script: "new Promise((done) => setTimeout(() => done(toppings.selectedOptions.length + ' chosen'), 300))" })).toContain("2 chosen");
    expect(await today("agent_browser_read", {})).toContain("Line 500 of the long text");
    await expect.poll(() => did).toEqual(["Olives,Basil", "menu"]);
  });

  job("saves no job of which a part was done with another tool", async () => {
    request = { id: "extras", text: "Order a pizza" };
    await control(open("/extras"));
    await today("agent_browser_select", { selector: "#toppings", values: ["Olives", "Basil"] });
    const { said } = await give({ steps: [press("Order")], learn: { title: "Order a pizza", lists: 2 } });
    expect(said).toContain("a part of it was done with another tool");
    expect((await give({ steps: [open("/extras"), press("Order")], learn: { title: "Order a pizza", lists: 1 } })).said).toContain("Saved as the job");
  });

  const learnIt = (title: string, steps: Step[], lists = 1, changes = {}) => give({ steps, learn: { title, lists, changes } });

  run("saves only the lists that did the job, not what was done before for the same request", async () => {
    change = ""; fresh("Order a mug and put me on the newsletter");
    await control(open("/blind"), press("Mug"), press("Order"));
    expect((await learnIt("Join the newsletter", [open("/news"), press("Subscribe")])).said).toContain("Saved as the job");
    fresh();
    await give({ job: { name: "join-the-newsletter" } });
    expect(did).toEqual(["subscribed"]);
  }, 60_000);

  run("does no job whose button was already pressed by hand for the same request", async () => {
    change = ""; fresh("Put me on the newsletter");
    await learnIt("Join the newsletter", [open("/news"), press("Subscribe")]);
    fresh("Put me on the newsletter");
    await control(open("/news"), press("Subscribe"));
    expect((await give({ job: { name: "join-the-newsletter" } })).said).toContain("was already pressed for this request");
    expect(did).toEqual(["subscribed"]);
  }, 60_000);

  run("leaves the paying step of a job to the bot, and does not call the job broken", async () => {
    change = ""; fresh("Pay it");
    await learnIt("Pay the open amount", [open("/pay"), press("Pay")]);
    try {
      for (const why of [PURCHASE_REFUSAL, PAY_ALONE_IN_A_LIST]) {
        fresh(); whyNotPaid = why;
        const { said } = await give({ job: { name: "pay-the-open-amount" } });
        expect(said).toContain("The job stopped at step 2");
        expect(said).toContain(why);
        expect(jobs.view("bot-e2e", "pay-the-open-amount")).toMatchObject({ title: "Pay the open amount" });
        expect(jobs.view("bot-e2e", "pay-the-open-amount")!.stoppedLastTime).toBeUndefined();
      }
    } finally { whyNotPaid = ""; }
  }, 60_000);

  run("does two jobs asked for at the same moment one after the other", async () => {
    change = ""; fresh("Order the Mug");
    await learnIt("Order something", [open("/blind"), press("Mug"), press("Order")], 1, { item: "Mug" });
    fresh("Order a mug and a plate");
    await Promise.all([give({ job: { name: "order-something", fill: { item: "Mug" } } }), give({ job: { name: "order-something", fill: { item: "Plate" }, again: true } })]);
    expect(did).toEqual(["ordered Mug", "ordered Plate"]);
  }, 60_000);

  run("leaves a box alone that is ticked already", async () => {
    change = ""; fresh("Order it as a gift");
    await learnIt("Order as a gift", [open("/gift"), press("Gift wrap"), press("Order")]);
    change = "ticked"; fresh();
    const { said } = await give({ job: { name: "order-as-a-gift" } });
    expect(did, said).toEqual(["wrapped"]);
  }, 60_000);

  run("answers no other question the first time it does a job again", async () => {
    change = ""; fresh("Save it");
    await learnIt("Save the draft", [open("/draft"), press("Save"), press("Yes")]);
    for (const other of ["Delete all older versions?", "Save the draft of 12 pages?"]) {
      change = other; fresh();
      expect((await give({ job: { name: "save-the-draft" } })).said).toContain("The job stopped at step 2");
      expect(did).toEqual([]);
    }
  }, 60_000);

  for (const [why, title, path, steps, changes] of [
    ["a code was put in", "Unlock it", "/pin", [press("4"), press("7"), press("2"), press("9")], {}],
    ["were the same this time", "Order to a table", "/table", [{ do: "type", name: "Quantity", text: "2" }, { do: "type", name: "Table", text: "2" }, press("Order")], { quantity: "2", table: "2" }],
    ["nothing changed after", "Press nothing", "/dead", [press("Nothing")], {}],
    ["nothing in these steps has to do with", "Join the newsletter", "/news", [press("Subscribe")], { account: "Osprey" }],
  ] as const satisfies ReadonlyArray<readonly [string, string, string, readonly Step[], Record<string, string>]>)
    run(`saves no job when it can't be done right again: ${why}`, async () => {
      change = ""; fresh();
      const { said } = await learnIt(title, [open(path), ...steps], 1, changes);
      expect(said).toContain("The job was not saved");
      expect(said).toContain(why);
    }, 60_000);
});
