import { expect, it } from "vite-plus/test";
import { runControlTako } from "../control-tako.ts";
import { startUi, UI_E2E_ENABLED, type LaunchedUi } from "./launched-ui.ts";
import { openBotSheet } from "./grok-nav.ts";

if (!UI_E2E_ENABLED) console.log("skipping tool selection UI: set TAKO_UI_E2E=1 to install the pinned browser");
interface SavedBot { id: string; name: string; toolScope?: { allow?: string[]; deny?: string[] }; busy?: boolean }

(UI_E2E_ENABLED ? it : it.skip)("saves, clears, rejects and duplicates owner tool selections without crossing bots", async () => {
  let launched: LaunchedUi | undefined;
  try {
    launched = await startUi(["--entry", "settings", "--mode", "hang"], { launchMs: 600_000 });
    const { info, ui, evaluate, snapshot } = launched;
    const click = (name: string) => ui("click", "--name", name);
    const bots = async (): Promise<SavedBot[]> => (await fetch(`${info.url}/api/bots?messages=0`).then(response => response.json())).bots;
    const initial = await bots();
    const first = initial.find(bot => bot.name === "Pepper")!;
    const second = initial.find(bot => bot.id !== first.id)!;
    const selectBot = (name: string) => evaluate(`(() => {
      const button = [...document.querySelectorAll('main > div button')].find(button => button.textContent.trim().endsWith(': ' + ${JSON.stringify(name)}));
      if (!button) throw new Error('Missing fixture bot'); button.click(); return true;
    })()`);
    const openSelection = async (name: string) => {
      await openBotSheet(ui, name, "tools");
      await evaluate("document.querySelector('[data-settings-sheet] [data-sheet-row=selection]').click(); true");
      await expect.poll(() => evaluate("Boolean(document.querySelector('button[aria-label=\"Tool selection\"]'))")).toBe(true);
    };
    const mode = async (value: "all" | "custom") => {
      await evaluate(`(() => {
        const pill = document.querySelector('button[aria-label="Tool selection"]');
        if (!pill || pill.disabled) throw new Error('Selection is unavailable');
        pill.click(); return true;
      })()`);
      await expect.poll(() => evaluate("Boolean(document.querySelector('[data-dropdown-list]'))")).toBe(true);
      await evaluate(`[...document.querySelectorAll('[data-dropdown-list] [role=option]')].find(option => option.textContent.trim() === ${JSON.stringify(value === "all" ? "All tools" : "Custom")}).click(); true`);
    };
    const fill = async (name: string, text: string) => {
      await evaluate(`(() => {
        const input = document.querySelector('textarea[aria-label=' + ${JSON.stringify(JSON.stringify(name))} + ']');
        if (!input || input.disabled) throw new Error('Selection field unavailable: ' + ${JSON.stringify(name)} + ', proposed ' + ${JSON.stringify(text)} + ', status ' + document.querySelector('[role=status]')?.textContent);
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, ${JSON.stringify(text)});
        input.dispatchEvent(new Event('input', { bubbles: true })); return true;
      })()`);
    };
    const closeSheet = async () => {
      for (let step = 0; step < 4 && await evaluate("Boolean(document.querySelector('[data-settings-sheet]'))"); step++) {
        await ui("press", "--keys", "Escape");
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      await expect.poll(() => evaluate("Boolean(document.querySelector('[data-settings-sheet]'))"), { timeout: 10_000 }).toBe(false);
    };
    const scope = async (id = first.id) => (await bots()).find(bot => bot.id === id)?.toolScope;
    await expect.poll(snapshot, { timeout: 10_000 }).toContain(`: ${first.name}`);
    await selectBot(first.name); await click("Open settings"); await openSelection(first.name);
    expect(await snapshot()).toContain('combobox "Tool selection" [expanded=false, ref=');
    expect(await snapshot()).toMatch(/combobox "Tool selection"[^\n]*: All tools/);
    await mode("custom");
    await fill("Allow (one per line)", "native:*\nmcp:mail:read_notes");
    await fill("Exclude (one per line)", "mcp:mail:send");
    await click("Save tool selection");
    const selected = { allow: ["native:*", "mcp:mail:read_notes"], deny: ["mcp:mail:send"] };
    await expect.poll(() => scope()).toEqual(selected);
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Custom selection saved");

    await fill("Allow (one per line)", "native:read*");
    expect(await evaluate("document.querySelector('button[aria-label=\"Save tool selection\"]')?.disabled")).toBe(true);
    expect(await scope()).toEqual(selected);
    await fill("Allow (one per line)", "");
    expect(await snapshot()).toContain("An empty allow list selects no tools");
    expect(await snapshot()).toContain("This AI cannot limit native tools");
    await click("Save tool selection");
    await expect.poll(() => scope()).toEqual({ allow: [], deny: ["mcp:mail:send"] });
    await expect.poll(snapshot).toContain("No tools selected");
    await mode("all");
    await expect.poll(() => scope()).toBeUndefined();

    const answerNextSave = (answer: string) => evaluate(`(() => {
      const fetch = window.fetch.bind(window);
      const refuse = (error) => new Response(JSON.stringify({ error }), { status: 409, headers: { 'content-type': 'application/json' } });
      window.fetch = (input, init) => {
        if (init?.method !== 'PATCH' || typeof init.body !== 'string' || !Object.hasOwn(JSON.parse(init.body), 'toolScope')) return fetch(input, init);
        window.fetch = fetch;
        return ${answer};
      }; return true;
    })()`);

    await answerNextSave("Promise.resolve(refuse('Fixture selection rejected'))");
    await mode("custom"); await fill("Allow (one per line)", "native:*");
    await click("Save tool selection");
    await expect.poll(snapshot).toContain("Fixture selection rejected");
    expect(await scope()).toBeUndefined();
    await click("Save tool selection");
    await expect.poll(() => scope()).toEqual({ allow: ["native:*"], deny: [] });
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Custom selection saved");

    await answerNextSave("new Promise(resolve => { window.rejectSelection = () => resolve(refuse('Late first-bot error')); })");
    await fill("Allow (one per line)", ""); await click("Save tool selection");
    await expect.poll(snapshot).toContain("Saving tool selection…");
    await closeSheet();
    expect(await evaluate("Boolean(document.getElementById('bot-panel'))"), "Escape closed the settings window, not the panel under it").toBe(true);
    await selectBot(second.name);
    await click("Open settings"); await openSelection(second.name);
    await expect.poll(snapshot).toMatch(/combobox "Tool selection"[^\n]*: All tools/);
    await evaluate("window.rejectSelection(); true");
    expect(await snapshot()).not.toContain("Late first-bot error");
    expect(await scope(second.id)).toBeUndefined();
    expect(await scope()).toEqual({ allow: ["native:*"], deny: [] });

    await selectBot(first.name);
    await evaluate(`(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (String(input) === '/api/bots' && init?.method === 'POST') {
          window.duplicateCreation = JSON.parse(init.body);
          window.fetch = fetch;
          return fetch(input, init).then(async response => {
            window.scopeAtCreation = (await response.clone().json()).bot.toolScope; return response;
          });
        } return fetch(input, init);
      }; return true;
    })()`);
    await closeSheet();
    await ui("press", "--keys", "Escape");
    await expect.poll(() => evaluate("Boolean(document.getElementById('bot-panel'))")).toBe(false);
    await click("Duplicate selected bot");
    await expect.poll(() => evaluate("window.scopeAtCreation"), { timeout: 10_000 }).toEqual({ allow: ["native:*"], deny: [] });
    expect(await evaluate("window.duplicateCreation.settings.toolScope")).toEqual({ allow: ["native:*"], deny: [] });
    await expect.poll(async () => (await bots()).find(bot => bot.name === `${first.name} copy`)?.toolScope).toEqual({ allow: ["native:*"], deny: [] });

    await selectBot(first.name); await click("Open settings"); await openSelection(first.name);
    await runControlTako(["send", "--bot", first.id, "--text", "Stay active for the settings test.", "--url", info.url]);
    await expect.poll(async () => (await bots()).find(bot => bot.id === first.id)?.busy).toBe(true);
    await expect.poll(() => evaluate("document.querySelector('button[aria-label=\"Tool selection\"]')?.disabled")).toBe(true);
    expect(await snapshot()).toContain("Wait until this bot finishes all active tasks");
    await runControlTako(["interrupt", "--bot", first.id, "--url", info.url]);
    await runControlTako(["wait", "--bot", first.id, "--timeout", "30", "--url", info.url]);
    await expect.poll(() => evaluate("document.querySelector('button[aria-label=\"Tool selection\"]')?.disabled")).toBe(false);
  } finally {
    await launched?.close();
  }
}, 900_000);
