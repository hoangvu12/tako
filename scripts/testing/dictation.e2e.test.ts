import { afterAll, describe, expect, it } from "vite-plus/test";
import { runControlTako } from "../control-tako.ts";
import { startUi, UI_E2E_ENABLED, type LaunchedUi } from "./launched-ui.ts";

describe("dictation in the isolated real browser", () => {
  let launched: LaunchedUi | undefined;
  afterAll(async () => { await launched?.close(); });

  (UI_E2E_ENABLED ? it : it.skip)("writes the words into the message, faint until they settle, and sends them on Enter once the last ones are in", async () => {
    launched = await startUi(["--entry", "dictation"], { launchMs: 180_000 });
    const { info, ui, evaluate } = launched;
    const input = () => evaluate('document.querySelector("textarea")?.value');
    const faint = () => evaluate('document.querySelector("[data-dictation-loose]")?.textContent ?? null');
    const button = (label: string) => evaluate(`Boolean(document.querySelector('button[aria-label="${label}"]'))`);
    const sent = async () => (await runControlTako(["messages", "--url", info.url, "--bot", info.botId]) as { messages: Array<{ role: string; text?: string }> }).messages.filter(message => message.role === "user").map(message => message.text);
    await expect.poll(() => button("Dictate"), { timeout: 20_000 }).toBe(true);
    await fetch(`${info.url}/api/voice/settings`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ dictationHears: { from: "deepgram" } }) });
    await expect.poll(async () => { await ui("click", "--name", "Dictate"); return evaluate("Boolean(window.dictation.take())"); }).toBe(true);
    await evaluate("window.dictation.take().microphoneLive(); true");
    await expect.poll(() => button("Stop dictating")).toBe(true);
    await evaluate('window.dictation.take().words("架空の一文目。", "架空の"); true');
    await expect.poll(input).toBe("架空の一文目。 架空の");
    expect(await faint()).toBe("架空の");
    await evaluate('window.dictation.take().words("架空の一文目。 架空の二文目。", ""); true');
    await expect.poll(input).toBe("架空の一文目。 架空の二文目。");
    expect(await faint()).toBeNull();
    await evaluate('document.querySelector("textarea")?.focus(); true');
    await ui("press", "--keys", "Enter");
    await expect.poll(() => evaluate("window.dictation.take().lastAsked()")).toBe("finish");
    expect(await sent()).toEqual([]);
    await evaluate('window.dictation.take().done("架空の一文目。 架空の二文目。"); true');
    await expect.poll(input).toBe("");
    await expect.poll(sent, { timeout: 20_000 }).toEqual(["架空の一文目。 架空の二文目。"]);
  }, 240_000);
});
