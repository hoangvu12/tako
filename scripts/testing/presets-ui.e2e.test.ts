import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { runControlDusk } from "../control-dusk.ts";
import { request } from "../mcp-server.ts";
import { UI_TOOLS_DIR } from "./control-dusk-ui.ts";
import { openTemplatesWhenFree } from "./grok-templates.ts";
import { clickByName } from "./grok-nav.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const forced = process.env.DUSK_UI_E2E === "1";
const enabled = forced || Boolean(binary);
const launchTimeout = forced && !binary ? 600_000 : 180_000;
if (!enabled) console.log("skipping presets UI e2e: set DUSK_UI_E2E=1 to install the pinned browser");
const evidence = (name: string) => join(ROOT, ".dusk-scratch", "verify-evidence", `presets-${name}.png`);

describe("Preset bots in the real renderer", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); });

  (enabled ? it : it.skip)("imports a preset file with its skills and notes", async () => {
    let stdout = "";
    let stderr = "";
    let info: { ui: string; url: string; botId: string; dataDir: string; logPath: string };
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-dusk.ts"), "ui", "launch"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", (chunk: Buffer) => { stdout += String(chunk); });
    child.stderr!.on("data", (chunk: Buffer) => { stderr += String(chunk); });
    child.on("error", (error) => { stderr += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`UI launcher exited: ${stderr}`);
      try { info = JSON.parse(stdout); return Boolean(info.ui); } catch { return false; }
    }, { timeout: launchTimeout, interval: 250 }).toBe(true);
    const ui = (verb: string, ...args: string[]) => runControlDusk(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const click = (name: string) => ui("click", "--name", name).catch((error: Error) => { throw new Error(`clicking "${name}": ${error.message}`); });
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const api = (path: string, method = "GET", body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, info.url);

    const presetText = JSON.stringify({ format: "openmaus.package", version: 2, package: {
      id: "sky", release: "1.0.0", name: "Sky", tagline: "A support bot.", summary: "Adds a preset bot to New bot.",
      category: "Community", author: { name: "Mira" }, license: "Unspecified", outcomes: ["Start new bots from a preset."], setupMinutes: 2,
      requirements: { apps: [], capabilities: [] }, agents: [],
      presets: [{ key: "support", name: "Sky", bot: { name: "Sky", title: "Support", soul: "Be kind and precise.\n", appearance: { color: "blue" } },
        skills: ["follow-up"], seed: { memory: { "MEMORY.md": "- Customers first.\n" } } }],
      skills: { version: 1, entries: [{ name: "follow-up", description: "Write a short follow-up.",
        instructions: "---\nname: follow-up\ndescription: Write a short follow-up.\n---\n\n# Follow-up\n" }] },
    } }, null, 2);

    await expect.poll(snapshot, { timeout: 10_000 }).toContain('button "You"');
    await openTemplatesWhenFree(ui);
    // the Templates tabs are pills in one strip: go by the tab role so the press lands on the tab, not a neighbour
    await clickByName(ui, "Import", "tab");
    await evaluate(`(() => { const input = document.querySelector('[role=dialog] input[type=file]'); const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(presetText)}], 'sky-1.0.0.dusk.json', { type: 'application/json' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Preset bots and skills · no section");
    const preview = await snapshot();
    expect(preview).toContain("Preset bots: 1 · appear in new bot");
    expect(preview).not.toContain("Team members");
    expect(preview).toContain("Preset bots (added to new bot)");
    await ui("screenshot", "--out", evidence("import-preview"));
    await click("Add presets");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Preset bots added to new bot: 1");
    const presets = (await api("/api/bot-presets")).presets as Array<{ id: string; name: string; source?: string }>;
    expect(presets).toEqual([expect.objectContaining({ name: "Sky" })]);
    process.stdout.write(`${JSON.stringify({ fixture: info!, imported: presets.length })}\n`);
  }, launchTimeout + 180_000);
});
