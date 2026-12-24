import { createHash } from "node:crypto";
import { closeSync, constants, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The name the extension asks its browser for, in the extension's own `background.js`. */
export const RELAY_NAME = "com.takodachi.browser_relay";

const UNSTAMPED = 'const BUILD = "";';
/** libuv's UV_FS_O_EXLOCK: Windows lets no other program open the file until this process ends, however it ends. */
const NOBODY_ELSE = 0x10000000;

export interface RelayProgram {
  program: string;
  script: string;
}

/** In the person's data, because the installer replaces the app's own folder at every update. */
export class ExtensionFolder {
  readonly path: string;
  readonly extension: string;
  readonly addresses: string;
  readonly hostManifest: string;
  readonly #starter: string;
  readonly #running: string;
  #appRuns: number | null = null;

  constructor(path: string) {
    this.path = path;
    this.extension = join(path, "extension");
    this.addresses = join(path, "addresses");
    this.hostManifest = join(path, `${RELAY_NAME}.json`);
    this.#starter = join(path, "relay.bat");
    this.#running = join(path, "running");
  }

  exists(): boolean {
    return existsSync(this.path);
  }

  write(source: string, relay: RelayProgram): void {
    mkdirSync(this.path, { recursive: true });
    const build = copyExtension(source, this.extension);
    this.#writeStarter(relay, build);
    this.#appRuns ??= openSync(this.#running, constants.O_RDWR | constants.O_CREAT | NOBODY_ELSE);
    this.#allowRelayFrom(`chrome-extension://${extensionId(source)}/`);
  }

  /** A relay that ran on would hold the app's files while the installer replaces them. */
  close(): void {
    if (this.#appRuns === null) return;
    this.#allowRelayFrom();
    closeSync(this.#appRuns);
    this.#appRuns = null;
  }

  remove(): void {
    this.close();
    rmSync(this.path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  /** Chromium starts no program whose manifest doesn't name the extension. */
  #allowRelayFrom(...origins: string[]): void {
    writeFileSync(this.hostManifest, JSON.stringify({ name: RELAY_NAME, description: "Tako", path: this.#starter, type: "stdio", allowed_origins: origins }));
  }

  #writeStarter({ program, script }: RelayProgram, build: string): void {
    const quoted = (path: string) => `"${path.replaceAll("%", "%%")}"`;
    writeFileSync(this.#starter, [
      "@echo off",
      "chcp 65001 >nul",
      `2>nul (>>"%~dp0running" (call )) && exit /b`,
      `set "ELECTRON_RUN_AS_NODE=1"`,
      `set "BROWSER_RELAY_DIR=%~dp0addresses"`,
      `set "BROWSER_EXTENSION_BUILD=${build}"`,
      `${quoted(program)} ${quoted(script)}`,
      "",
    ].join("\r\n"));
  }
}

/** Chromium's id for an unpacked extension with a key: the key's hash, written with the letters a to p. */
export function extensionId(source: string): string {
  const { key } = JSON.parse(readFileSync(join(source, "manifest.json"), "utf8")) as { key: string };
  const hash = createHash("sha256").update(Buffer.from(key, "base64")).digest("hex").slice(0, 32);
  return [...hash].map((digit) => String.fromCharCode(97 + Number.parseInt(digit, 16))).join("");
}

/** A loaded extension runs its old code until it reloads, so the code itself has to say which build it is. */
function copyExtension(source: string, target: string): string {
  const files = readdirSync(source);
  const hash = createHash("sha256");
  for (const file of files) hash.update(file).update("\0").update(readFileSync(join(source, file)));
  const build = hash.digest("hex").slice(0, 12);
  mkdirSync(target, { recursive: true });
  for (const file of files) {
    if (file !== "background.js") { cpSync(join(source, file), join(target, file)); continue; }
    const code = readFileSync(join(source, file), "utf8");
    if (!code.includes(UNSTAMPED)) throw new Error(`the extension's background.js has no line ${UNSTAMPED}`);
    writeFileSync(join(target, file), code.replace(UNSTAMPED, `const BUILD = "${build}";`));
  }
  for (const file of readdirSync(target)) if (!files.includes(file)) rmSync(join(target, file), { recursive: true });
  return build;
}
