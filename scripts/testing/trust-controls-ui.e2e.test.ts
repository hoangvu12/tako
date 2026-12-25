// Real renderer, disposable fake engine and browser profile only.
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { runControlTako } from "../control-tako.ts";
import type { AppActionListing, AppListing, ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import { agentBrowser, sessionEnv, UI_TOOLS_DIR, type UiHandle } from "./control-tako-ui.ts";
import { clickByName, openBotSheet, refWithin, settled, sheetPage } from "./grok-nav.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const enabled = process.env.TAKO_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
const GMAIL: AppListing = { id: "gmail", label: "Gmail", about: "Read, search and send mail", categories: ["Communication"], logo: "", actions: 2, ways: [{ kind: "sign-in", fields: [] }] };
const WORK: ConnectedAccount = { id: "acc_1", app: "gmail", label: "Work", way: "sign-in", connectedAt: 1 };
const GMAIL_ACTIONS: AppActionListing[] = [
  { name: "gmail_search_mail", label: "Find email", about: "Finds email by words or sender.", effect: "read" },
  { name: "send_email", label: "Send email", about: "Sends an email.", effect: "write" },
];
const APP_ANSWERS = {
  "**/api/connectors/accounts": { accounts: [WORK] },
  "**/api/connectors/apps": [GMAIL],
  "**/api/connectors/apps/gmail/actions": GMAIL_ACTIONS,
};
interface FixtureInfo { ui: string; url: string; logPath: string }
interface SavedBot { id: string; name: string; modelSelection: { instanceId: string; model: string }; outbound?: unknown; connectorScopes?: unknown; fallback?: unknown }

describe("trust controls in the real renderer", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => {
    if (child?.connected) child.send("stop");
    await waitForExit(child, { graceMs: 30_000 });
  });

  (enabled ? it : it.skip)("saves outbound limits, app limits and backup AIs from the bot's settings pages", async () => {
    let output = "", errors = "";
    let info!: FixtureInfo;
    const launcher = new URL("./control-tako-ui.ts", import.meta.url).href;
    const bootstrap = `import { launchUi } from ${JSON.stringify(launcher)};
      process.on('message', message => { if (message === 'stop') process.emit('SIGINT'); });
      try { await launchUi(['--tool-calls', '[{"name":"Bash","input":{"command":"echo fixture"},"ok":true}]']); } finally { process.disconnect(); }`;
    child = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", bootstrap], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    child.stdout!.on("data", (chunk: Buffer) => { output += String(chunk); });
    child.stderr!.on("data", (chunk: Buffer) => { errors += String(chunk); });
    child.on("error", error => { errors += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`UI launcher exited: ${errors}`);
      try { info = JSON.parse(output); return Boolean(info.ui); } catch { return false; }
    }, { timeout: 300_000, interval: 250 }).toBe(true);

    const ui = (verb: string, ...args: string[]) => runControlTako(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const click = (name: string) => ui("click", "--name", name);
    const type = async (name: string, text: string) => {
      // The mapped browser "type" appends and refocuses the field. Clear
      // through the native input setter first, including React's input event.
      await evaluate(`(() => {
        const input = [...document.querySelectorAll('input')].find(el => el.getAttribute('aria-label') === ${JSON.stringify(name)});
        if (!input) throw new Error('No input to clear');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await ui("type", "--ref", await refWithin(ui, `dialog ${JSON.stringify(name)}`, name, "spinbutton"), "--text", text);
    };
    const page = "document.querySelector('[data-settings-sheet] .settings-wipe-layer:not([data-wipe-out])')";
    const openRow = async (name: string) => {
      const row = `${page}?.querySelector('[data-sheet-row=${JSON.stringify(name)}]')`;
      await expect.poll(() => evaluate(`Boolean(${row})`), { timeout: 10_000, message: `row ${name}` }).toBe(true);
      await settled(ui);
      await evaluate(`${row}.click(); true`);
    };
    const back = async () => {
      await settled(ui);
      await evaluate(`${page}.querySelector('[data-settings-back]').click(); true`);
      await settled(ui);
    };
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const bots = async (): Promise<SavedBot[]> => (await fetch(`${info.url}/api/bots`).then(response => response.json())).bots;
    const bot = (await bots()).find(candidate => candidate.name === "Pepper")!;
    expect(bot).toBeDefined();
    const saved = async () => (await bots()).find(candidate => candidate.id === bot.id)!;

    // the bot runs a harmless fixture tool first. Its Activity panel, which showed that run, left the Share menu on
    // purpose in 65902595e, so the run is not read back on screen here.
    await runControlTako(["send", "--bot", bot.id, "--text", "Run the harmless fixture tool.", "--url", info.url]);
    await runControlTako(["wait", "--bot", bot.id, "--timeout", "20", "--url", info.url]);

    const handle = JSON.parse(readFileSync(info.ui, "utf8")) as UiHandle;
    const browser = (...args: string[]) => agentBrowser(handle.binary, sessionEnv(handle), args);
    for (const [url, answer] of Object.entries(APP_ANSWERS)) await browser("network", "route", url, "--body", JSON.stringify(answer));
    await browser("reload");

    await openBotSheet(ui, "Pepper", "permissions");
    // Sending on your behalf is a menu on its row
    await clickByName(ui, "Sending on your behalf", "combobox");
    await clickByName(ui, "Allow a daily amount", "option");
    // the daily amount is a row that opens a small form
    await ui("eval", "--js", "document.querySelector('[data-settings-sheet] [data-sheet-row=per-day]').click(); true");
    await type("Per day", "7");
    await clickByName(ui, "Save", "button");
    await expect.poll(async () => (await saved()).outbound, { timeout: 10_000 }).toEqual({ policy: "allow", dailyCap: 7 });
    await clickByName(ui, "Sending on your behalf", "combobox");
    await clickByName(ui, "Ask every time", "option");
    await expect.poll(async () => (await saved()).outbound, { timeout: 10_000 }).toEqual({ policy: "ask", dailyCap: 7 });

    await sheetPage(ui, "tools");
    // Which apps opens the app limits as a page of the sheet; each app's access is a menu on its row
    await openRow("app-limits");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Limit this bot to specific apps");
    await click("Limit this bot to specific apps");
    await expect.poll(async () => (await saved()).connectorScopes, { timeout: 10_000 }).toEqual({ apps: {} });
    await clickByName(ui, /access$/, "combobox");
    await clickByName(ui, "Read", "option");
    await expect.poll(async () => (await saved()).connectorScopes, { timeout: 10_000 }).toEqual({ apps: { gmail: "read" } });
    await openRow("grants");
    await openRow("grant:gmail");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Find email");
    expect(await snapshot()).toContain("Send email");
    await back();
    await back();
    await clickByName(ui, /access$/, "combobox");
    await clickByName(ui, "Read & write", "option");
    await expect.poll(async () => (await saved()).connectorScopes, { timeout: 10_000 }).toEqual({ apps: { gmail: "write" } });
    await click("Limit this bot to specific apps");
    await expect.poll(async () => (await saved()).connectorScopes, { timeout: 10_000 }).toBeUndefined();
    // Seed a saved chain without any real account/auth or execution. The
    // bot's Backup AIs page must remove it via the existing bot patch queue.
    const seeded = await fetch(`${info.url}/api/bots/${bot.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ fallback: [{ instanceId: bot.modelSelection.instanceId, model: bot.modelSelection.model }] }),
    });
    expect(seeded.ok).toBe(true);
    await sheetPage(ui, "backups");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain('list "Backup AIs"');
    await clickByName(ui, /^Remove .+ from backups$/, "button");
    await expect.poll(async () => (await saved()).fallback, { timeout: 10_000 }).toEqual([]);
    expect((await saved()).modelSelection).toEqual(bot.modelSelection);
    await ui("press", "--keys", "Escape");

    // Department memory was edited from the team map, which 4c3c20c48 removed on purpose with departments; nothing in
    // the app edits it now, so this run ends with the bot's own controls.
  }, 420_000);
});
