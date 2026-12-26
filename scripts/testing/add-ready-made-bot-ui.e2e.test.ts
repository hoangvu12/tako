import { expect, it } from "vite-plus/test";
import { startUi, UI_E2E_ENABLED, type LaunchedUi } from "./launched-ui.ts";
import { openTemplatesWhenFree } from "./grok-templates.ts";

if (!UI_E2E_ENABLED) console.log("skipping the ready-made bot UI: set TAKO_UI_E2E=1 to install the pinned browser");

(UI_E2E_ENABLED ? it : it.skip)("adds a ready-made bot from Templates in one press, as exactly one bot, with no review step", async () => {
  let launched: LaunchedUi | undefined;
  try {
    launched = await startUi();
    const { info, ui, snapshot } = launched;
    const bots = async () => (await fetch(`${info.url}/api/bots?messages=0`).then(response => response.json())).bots as Array<{ id: string; name: string }>;
    const before = await bots();
    await openTemplatesWhenFree(ui);
    await expect.poll(snapshot, { timeout: 20_000 }).toContain("Add Quinn, Researcher");
    // since the one create flow (89d92585f) Add makes the bot at once: there is no review
    await ui("click", "--name", "Add Quinn, Researcher");
    await expect.poll(async () => (await bots()).length, { timeout: 15_000 }).toBe(before.length + 1);
    const created = (await bots()).filter(bot => !before.some(old => old.id === bot.id));
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ name: "Quinn" });
  } finally { await launched?.close(); }
}, 720_000);
