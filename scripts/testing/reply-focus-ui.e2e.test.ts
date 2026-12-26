import { expect, it } from "vite-plus/test";
import { startUi, UI_E2E_ENABLED, UI_BROWSER_INSTALLED, type LaunchedUi } from "./launched-ui.ts";

if (!UI_E2E_ENABLED) console.info("skipping reply focus UI e2e: set TAKO_UI_E2E=1 to install the pinned browser");

(UI_E2E_ENABLED ? it : it.skip)("puts the caret in the draft when a message is chosen to reply to", async () => {
  let launched: LaunchedUi | undefined;
  try {
    launched = await startUi();
    const { ui, evaluate } = launched;
    const focused = () => evaluate("document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName");

    await expect.poll(() => evaluate("Boolean(document.querySelector('button[aria-label=\"Reply to message\"]'))"), { timeout: 15_000 }).toBe(true);
    await evaluate("(() => { document.querySelector('button[aria-label=\"Reply to message\"]').focus(); return true; })()");
    expect(await focused()).toBe("Reply to message");
    await ui("press", "--keys", "Enter");
    await expect.poll(() => evaluate("/Replying to Pepper/.test(document.body.innerText)"), { timeout: 5_000 }).toBe(true);
    await expect.poll(focused, { timeout: 5_000 }).toBe("Message Pepper");
    await ui("press", "--keys", "h");
    await ui("press", "--keys", "i");
    expect(await evaluate("document.querySelector('textarea[aria-label=\"Message Pepper\"]').value")).toBe("hi");

    await evaluate("(() => { document.activeElement.blur(); return true; })()");
    await evaluate("(() => { document.querySelector('button[aria-label=\"Cancel reply\"]').click(); return true; })()");
    await expect.poll(() => evaluate("/Replying to Pepper/.test(document.body.innerText)"), { timeout: 5_000 }).toBe(false);
    expect(await focused()).toBe("BODY");
  } finally {
    await launched?.close();
  }
}, UI_BROWSER_INSTALLED ? 240_000 : 720_000);
