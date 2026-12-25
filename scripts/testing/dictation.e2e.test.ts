import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { runControlTako } from "../control-tako.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const enabled = process.env.TAKO_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));

describe("dictation in the isolated real browser", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); });

  (enabled ? it : it.skip)("writes the words into the message, faint until they settle, and sends them on Enter once the last ones are in", async () => {
    let output = "";
    let errors = "";
    let info: { ui: string; url: string; botId: string };
    child = spawn(process.execPath, ["--experimental-strip-types", join(root, "scripts/control-tako.ts"), "ui", "launch", "--entry", "dictation"], {
      cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", chunk => { output += String(chunk); });
    child.stderr!.on("data", chunk => { errors += String(chunk); });
    child.on("error", error => { errors += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`Fixture exited: ${errors}`);
      try { info = JSON.parse(output); return Boolean(info.ui); } catch { return false; }
    }, { timeout: 180_000 }).toBe(true);
    const ui = (verb: string, ...args: string[]) => runControlTako(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const input = () => evaluate('document.querySelector("textarea")?.value');
    const faint = () => evaluate('document.querySelector("[data-dictation-loose]")?.textContent ?? null');
    const button = (label: string) => evaluate(`Boolean(document.querySelector('button[aria-label="${label}"]'))`);
    const sent = async () => (await runControlTako(["messages", "--url", info.url, "--bot", info.botId]) as { messages: Array<{ role: string; text?: string }> }).messages.filter(message => message.role === "user").map(message => message.text);
    await expect.poll(() => button("Dictate"), { timeout: 20_000 }).toBe(true);
    await fetch(`${info.url}/api/voice/settings`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ dictationService: "deepgram" }) });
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
