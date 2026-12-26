import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { request } from "../mcp-server.ts";
import { startUi, UI_E2E_ENABLED, UI_LAUNCH_MS, type LaunchedUi } from "./launched-ui.ts";
import { openTemplatesWhenFree } from "./grok-templates.ts";
import { clickByName } from "./grok-nav.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
if (!UI_E2E_ENABLED) console.log("skipping presets UI e2e: set TAKO_UI_E2E=1 to install the pinned browser");
const evidence = (name: string) => join(ROOT, ".tako-scratch", "verify-evidence", `presets-${name}.png`);

describe("Preset bots in the real renderer", () => {
  let launched: LaunchedUi | undefined;
  afterAll(async () => { await launched?.close(); });

  (UI_E2E_ENABLED ? it : it.skip)("imports a preset file with its skills and notes", async () => {
    launched = await startUi();
    const { info, ui, evaluate, snapshot } = launched;
    const click = (name: string) => ui("click", "--name", name).catch((error: Error) => { throw new Error(`clicking "${name}": ${error.message}`); });
    const api = (path: string, method = "GET", body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, info.url);

    const presetText = JSON.stringify({ format: "tako.package", version: 2, package: {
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
    await evaluate(`(() => { const input = document.querySelector('[role=dialog] input[type=file]'); const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(presetText)}], 'sky-1.0.0.tako.json', { type: 'application/json' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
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
    process.stdout.write(`${JSON.stringify({ fixture: info, imported: presets.length })}\n`);
  }, UI_LAUNCH_MS + 180_000);
});
