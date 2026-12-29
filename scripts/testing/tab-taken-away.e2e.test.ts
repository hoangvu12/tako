import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { openBrowsers } from "../../apps/server/browser/open-browser/address.ts";
import { createDeviceBrowser } from "../../apps/server/browser/open-browser/device-browser.ts";
import { launchPipeChrome, type PipeChrome } from "../../apps/server/testing/chrome-pipe.ts";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { soon } from "../../apps/server/testing/scripted-bots.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";
import { realBrowser } from "./real-browser.ts";

const enabled = process.platform === "linux" && (process.env.TAKO_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env })));
const OPEN_BROWSER = join(import.meta.dirname, "../../apps/server/browser/open-browser");
const RELAY = "com.tako.browser_relay";
const TAKOS_EXTENSION = "jgbjfehgebkpdhkhddhflpoikfkeanfh";

const FORM = `<!doctype html><title>Sign up</title><input id=user aria-label=User><input id=city aria-label=City><textarea id=note aria-label=Note></textarea>
  <input id=chat aria-label=Chat onkeydown="if (event.key === 'Enter') { sent.push(value); value = '' }"><input id=short aria-label=Short maxlength=3><input id=jumps aria-label=Jumps onfocus="send.focus()"><input id=stubborn aria-label=Stubborn oninput="this.value='no'"><button id=send onclick="document.title='Sent '+user.value">Send</button><script>
  const heard = [], sent = []; for (const type of ["keydown", "input", "keyup", "change"]) addEventListener(type, () => heard.push(type), true);</script>`;
const MENU = `const stays = location.pathname === "/stays"; let menu;
  const show = ({ target }) => { if (menu || !target.matches("input,textarea")) return; menu = document.createElement("iframe"); menu.src = chrome.runtime.getURL("menu.html"); document.body.append(menu); };
  const hide = () => { if (!stays) { menu?.remove(); menu = null; } };
  for (const type of ["focusin", "input"]) addEventListener(type, show, true);
  addEventListener("focusout", hide, true); addEventListener("blur", hide);`;

let scratch: string, site: Server, origin: string, chrome: PipeChrome, browser: ReturnType<typeof createDeviceBrowser>, engineBefore: string | undefined;

beforeAll(async () => {
  if (!enabled) return;
  scratch = mkdtempSync("/tmp/tako-taken-");
  const { engine, chrome: program } = await realBrowser(scratch);
  engineBefore = process.env.TAKO_AGENT_BROWSER_PATH;
  process.env.TAKO_AGENT_BROWSER_PATH = engine;
  site = createServer(({ url, headers }, res) => {
    const other = `http://pay.localhost:${headers.host!.split(":")[1]}/closes`;
    res.writeHead(200, { "content-type": "text/html" }).end(url === "/framed" ? `<!doctype html><title>Pay</title><iframe width=600 height=300 src="${other}"></iframe>` : FORM);
  });
  await new Promise<void>((listening) => site.listen(0, "127.0.0.1", listening));
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

  const passwordManager = join(scratch, "password-manager"), addresses = join(scratch, "addresses");
  mkdirSync(passwordManager);
  for (const [name, text] of Object.entries({
    "manifest.json": JSON.stringify({ manifest_version: 3, name: "Passwords", version: "1", content_scripts: [{ matches: ["<all_urls>"], js: ["menu.js"], all_frames: true }], web_accessible_resources: [{ matches: ["<all_urls>"], resources: ["menu.html"] }] }),
    "menu.html": "<p>Your passwords</p>", "menu.js": MENU,
  })) writeFileSync(join(passwordManager, name), text);

  chrome = await launchPipeChrome(program, ["--enable-unsafe-extension-debugging"]);
  const hosts = join(chrome.profile, "NativeMessagingHosts"), starter = join(scratch, "relay.sh");
  mkdirSync(hosts, { recursive: true });
  writeFileSync(starter, `#!/bin/sh\nBROWSER_RELAY_DIR='${addresses}' BROWSER_EXTENSION_BUILD='' exec '${process.execPath}' '${join(OPEN_BROWSER, "relay.ts")}'\n`);
  chmodSync(starter, 0o755);
  writeFileSync(join(hosts, `${RELAY}.json`), JSON.stringify({ name: RELAY, description: "Tako", path: starter, type: "stdio", allowed_origins: [`chrome-extension://${TAKOS_EXTENSION}/`] }));
  for (const path of [join(OPEN_BROWSER, "extension"), passwordManager]) await chrome.send("Extensions.loadUnpacked", { path });
  await soon(async () => (await openBrowsers(addresses)).length).toEqual(1);
  const [open] = await openBrowsers(addresses);
  browser = createDeviceBrowser({
    dataDir: scratch, takosAddresses: () => ({ ports: [], hosts: [] }), remember: () => {},
    personsBrowser: { connected: async () => open!, setUp: async () => open! },
  });
}, 120_000);

afterAll(async () => {
  if (!enabled) return;
  await browser?.letGoOfAll();
  await chrome?.close();
  site?.close();
  if (engineBefore === undefined) delete process.env.TAKO_AGENT_BROWSER_PATH; else process.env.TAKO_AGENT_BROWSER_PATH = engineBefore;
  if (scratch) await removeTempDir(scratch);
}, 60_000);

async function botOn(path: string) {
  const chat = path.slice(1);
  const use = async (tool: string, args: Record<string, unknown>) => {
    const { content, isError } = await browser.call({ bot: { id: "bot", name: "Bo", color: "" }, chat }, `agent_browser_${tool}`, args, new AbortController().signal, async () => {});
    return { failed: isError === true, text: content.map((part) => "text" in part ? part.text : "").join("\n") };
  };
  await browser.setupFor(chat, "agent_browser_open", { appData: "", home: scratch } as never);
  expect(await use("open", { url: origin + path })).toMatchObject({ failed: false });
  const read = async (script: string) => /"(.*)"/u.exec((await use("eval", { script })).text)?.[1];
  return { use, read };
}

it.skipIf(!enabled)("gets its tab back when Chrome takes it away, and types no text twice", { timeout: 120_000 }, async () => {
  const closing = await botOn("/closes");
  const typed = await closing.use("type", { selector: "#user", text: "ada-lovelace" });
  expect(typed).toMatchObject({ failed: false, text: expect.stringContaining("Chrome took your tab away (target_closed") });
  expect(await closing.use("fill", { selector: "#city", text: "Huế" })).toMatchObject({ failed: false });
  expect(await closing.use("fill", { selector: "#note", text: "one\ntwo" })).toMatchObject({ failed: false });
  expect(await closing.read("[user.value, city.value, note.value.replace('\\n', '/')].join(' ')")).toBe("ada-lovelace Huế one/two");
  expect(await closing.read("[...new Set(heard)].sort().join(' ')")).toBe("change input keydown keyup");
  expect(await closing.use("fill", { selector: "#stubborn", text: "yes" })).toMatchObject({ failed: true, text: expect.stringContaining("The page did not take the text") });
  expect((await closing.use("type", { selector: "#chat", text: "hello\n" })).text).toContain("not known whether");
  expect(await closing.read("chat.value + sent.join()")).toMatch(/^(hello)?$/u);
  expect(await closing.use("fill", { selector: "#short", text: "hello" })).toMatchObject({ failed: true, text: expect.stringContaining("The page did not take the text") });
  await closing.use("fill", { selector: "#jumps", text: "Berlin" });
  expect(await closing.read("[city.value, short.value.length <= 3].join(' ')")).toBe("Huế true");
  expect((await closing.use("click", { selector: "#city" })).text).toMatch(/click may not have arrived/u);
  expect(await closing.use("click", { selector: "button" })).toMatchObject({ failed: false });
  expect(await closing.read("document.title")).toBe("Sent ada-lovelace");

  const staying = await botOn("/stays");
  const stuck = await staying.use("fill", { selector: "#city", text: "Huế" });
  expect(stuck).toMatchObject({ failed: true, text: expect.stringMatching(/^Another extension's menu/u) });
  expect(stuck.text).toContain("Cannot access a chrome-extension://");
  expect(await staying.use("tab_new", { url: `${origin}/stays` })).toMatchObject({ failed: false });
  expect(await staying.use("eval", { script: "city.value = 'Huế'" })).toMatchObject({ failed: false });
  expect(await staying.read("city.value")).toBe("Huế");

  const crashing = await botOn("/crashes");
  await crashing.use("eval", { script: "city.value = 'Huế'" });
  const { targetInfos } = await chrome.send("Target.getTargets") as { targetInfos: Array<{ targetId: string; url: string }> };
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId: targetInfos.find(({ url }) => url === `${origin}/crashes`)!.targetId });
  await chrome.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id: 1, method: "Page.crash" }) });
  expect((await crashing.use("fill", { selector: "#user", text: "ada" })).text).toMatch(/Inspector\.targetCrashed.*what was typed on it before is gone/u);
  expect(await crashing.use("fill", { selector: "#user", text: "ada" })).toMatchObject({ failed: false });
  expect(await crashing.read("[user.value, city.value].join('/')")).toBe("ada/");
});

it.skipIf(!enabled)("says in plain words that a field in another site's frame was lost during a step", { timeout: 120_000 }, async () => {
  const { use } = await botOn("/framed");
  const refusals: string[] = [];
  for (const tool of ["type", "fill", "fill"]) {
    const ref = /textbox "City" \[ref=(e\d+)\]/u.exec((await use("snapshot", {})).text)![1];
    const { failed, text } = await use(tool, { selector: `@${ref}`, text: "Oslo" });
    if (failed) refusals.push(text);
  }
  expect(refusals.length).toBeGreaterThan(0);
  for (const text of refusals) {
    expect(text).toContain("Look at the page before doing it again.");
    expect(text).not.toContain("CDP");
  }
});
