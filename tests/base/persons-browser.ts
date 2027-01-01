import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterAll } from "vite-plus/test";
import { INSTALLED_CHROME } from "./bots-browser.ts";
import { browserExtension } from "./server-command.ts";
import { comesTrue } from "./time-left.ts";

const RELAY = "com.tako.browser_relay", EXTENSION = "jgbjfehgebkpdhkhddhflpoikfkeanfh";
const beside = (name: string) => fileURLToPath(new URL(name, import.meta.url));

interface Tab { type: string; url: string; title: string; attached: boolean }

export class PersonsBrowser {
  readonly startsTheServerWith = ["--import", beside("pretend-desktop-app.mjs")];
  readonly #profile = mkdtempSync(join(tmpdir(), "tako-persons-browser-"));
  readonly #waiting = new Map<number, PromiseWithResolvers<Record<string, unknown>>>();
  #toChrome!: Writable;
  #addresses = "";

  async opens(dataDir: string): Promise<Record<string, string>> {
    this.#addresses = join(dataDir, "browser-extension", "addresses");
    const hosts = join(this.#profile, "NativeMessagingHosts"), starter = join(this.#profile, "relay.sh");
    mkdirSync(hosts);
    writeFileSync(starter, `#!/bin/sh\nBROWSER_RELAY_DIR='${this.#addresses}' BROWSER_EXTENSION_BUILD='' exec '${process.execPath}' --experimental-strip-types '${join(browserExtension(), "../relay.ts")}'\n`);
    chmodSync(starter, 0o755);
    writeFileSync(join(hosts, `${RELAY}.json`), JSON.stringify({ name: RELAY, description: "Tako", path: starter, type: "stdio", allowed_origins: [`chrome-extension://${EXTENSION}/`] }));
    const chrome = spawn(INSTALLED_CHROME, [
      "--headless=new", "--no-sandbox", "--no-first-run", "--use-mock-keychain", "--password-store=basic", "--disable-background-networking", "--disable-component-update", "--disable-sync",
      "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", `--user-data-dir=${this.#profile}`, "about:blank",
    ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
    this.#toChrome = chrome.stdio[3] as Writable;
    createInterface({ input: (chrome.stdio[4] as Readable).setEncoding("utf8").compose(async function* (pieces: AsyncIterable<string>) { for await (const piece of pieces) yield piece.replaceAll("\0", "\n"); }) }).on("line", (line) => {
      const { id, result, error } = JSON.parse(line) as { id?: number; result?: Record<string, unknown>; error?: { message: string } };
      const waiting = id === undefined ? undefined : this.#waiting.get(id);
      if (error) waiting?.reject(new Error(`the person's Chrome refused: ${error.message}`));
      else waiting?.resolve(result!);
    });
    const gone = new Promise((resolve) => chrome.once("exit", resolve));
    afterAll(async () => {
      chrome.kill();
      await gone;
      rmSync(this.#profile, { recursive: true, force: true, maxRetries: 5 });
    });
    return { TAKO_AGENT_DESKTOP_PATH: beside("pretend-desktop-program.mjs") };
  }

  async getsTheExtension(): Promise<{ port: number }> {
    await this.#asks("Extensions.loadUnpacked", { path: browserExtension() });
    const address = await comesTrue("the extension is connected to Tako", () => existsSync(this.#addresses) && readdirSync(this.#addresses).find((name) => name.endsWith(".json")));
    return JSON.parse(readFileSync(join(this.#addresses, address), "utf8")) as { port: number };
  }

  async shows(url: string): Promise<void> {
    await this.#asks("Target.createTarget", { url });
  }

  async tabsHeldByBots(): Promise<string[]> {
    return (await this.#tabs()).filter(({ attached }) => attached).map(({ url }) => url);
  }

  async titles(): Promise<string[]> {
    return (await this.#tabs()).map(({ title }) => title);
  }

  async #tabs(): Promise<Tab[]> {
    return ((await this.#asks("Target.getTargets")).targetInfos as Tab[]).filter(({ type, url }) => type === "page" && url !== "about:blank");
  }

  async #asks(method: string, params: object = {}): Promise<Record<string, unknown>> {
    const id = this.#waiting.size + 1, answer = Promise.withResolvers<Record<string, unknown>>();
    this.#waiting.set(id, answer);
    this.#toChrome.write(`${JSON.stringify({ id, method, params })}\0`);
    return await answer.promise;
  }
}
