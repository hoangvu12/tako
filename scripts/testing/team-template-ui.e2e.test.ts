import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { runControlTako } from "../control-tako.ts";
import { request } from "../mcp-server.ts";
import { startUi, UI_E2E_ENABLED, UI_LAUNCH_MS, type LaunchedUi } from "./launched-ui.ts";
import { clickByName } from "./grok-nav.ts";
import { openTemplatesWhenFree } from "./grok-templates.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
if (!UI_E2E_ENABLED) console.log("skipping template UI e2e: set TAKO_UI_E2E=1 to install the pinned browser");

describe("additive template imports in the real renderer", () => {
  let launched: LaunchedUi | undefined;
  afterAll(async () => { await launched?.close(); });

  (UI_E2E_ENABLED ? it : it.skip)("adds GitHub and file templates as sections without losing existing chats", async () => {
    launched = await startUi();
    const { info, ui, evaluate, snapshot } = launched;
    const click = (name: string) => ui("click", "--name", name);
    const api = (path: string, method = "GET", body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, info.url);
    const control = (...args: string[]) => runControlTako([...args, "--url", info.url]);
    await api(`/api/bots/${info.botId}`, "PATCH", { section: "Existing work", chiefOfStaff: true });
    await control("new-bot", "--name", "Personal helper", "--section", "Personal");
    await control("send", "--bot", info.botId, "--text", "Keep this original conversation after importing templates.");
    expect(await control("wait", "--bot", info.botId, "--timeout", "30")).toMatchObject({ status: "settled" });
    const original = await api("/api/bots");
    const withoutReadState = (value: unknown) => JSON.parse(JSON.stringify(value, (key, field) => key === "unread" || key === "lastReadMessageId" ? undefined : field));
    const transcript = await control("messages", "--bot", info.botId, "--limit", "10");
    const manifest = { format: "tako.team", version: 2, team: { name: "Sales crew", members: [
      { key: "researcher", name: "Lead finder", appearance: { color: "cyan" } },
      { key: "writer", name: "Outreach writer", appearance: { color: "purple" } },
    ] } };
    await evaluate(`(() => {
      window.templateFixture = ${JSON.stringify(manifest)};
      const originalFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const path = String(input);
        const reply = value => Promise.resolve(new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } }));
        if (path === '/api/team-library/github' && init?.method === 'POST') return reply(window.templateFixture);
        return originalFetch(input, init);
      };
      return true;
    })()`);
    for (const source of ["github", "file"]) {
      await openTemplatesWhenFree(ui);
      await clickByName(ui, "Import", "tab");
      if (source === "github") {
        await ui("type", "--name", "Template link", "--text", "github.com/fixture/sales-crew");
        await expect.poll(snapshot, { timeout: 10_000 }).toContain('button "Load"');
        await click("Load");
      } else {
        await evaluate(`(() => { const input = document.querySelector('[role=dialog] input[type=file]'); const transfer = new DataTransfer(); transfer.items.add(new File([JSON.stringify(window.templateFixture)], 'sales.takoteam.json', { type: 'application/json' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      }
      await expect.poll(snapshot, { timeout: 10_000 }).toContain("Adds a new section for Sales crew");
      await click("Add team");
      const section = source === "github" ? "Sales crew" : "Sales crew 2";
      await expect.poll(snapshot, { timeout: 10_000 }).toContain(`button "${section}"`);
      const current = await api("/api/bots");
      expect(current.bots.filter((bot: { section?: string }) => bot.section === section)).toHaveLength(2);
      for (const bot of original.bots) expect(withoutReadState(current.bots.find((value: { id: string }) => value.id === bot.id))).toEqual(withoutReadState(bot));
      expect(withoutReadState(await control("messages", "--bot", info.botId, "--limit", "10"))).toEqual(withoutReadState(transcript));
      expect(await snapshot()).toContain('button "Existing work"');
      expect(await snapshot()).toContain('button "Personal"');
    }
    const evidence = join(ROOT, ".tako-scratch", "verify-evidence", "template-import-sections.png");
    await ui("screenshot", "--out", evidence);
  }, UI_LAUNCH_MS + 120_000);
});
