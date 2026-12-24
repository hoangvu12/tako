import { createHash } from "node:crypto";
import { closeSync, constants, cpSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The name the extension asks its browser for, in the extension's own `background.js`. */
export const RELAY_NAME = "com.takodachi.browser_relay";

const UNSTAMPED = 'const BUILD = "";';
/** libuv's UV_FS_O_EXLOCK: Windows lets no other program open the file until this process ends, however it ends. */
const NOBODY_ELSE = 0x10000000;

export interface RelayProgram {
  /** The app's own program, which runs as Node. */
  program: string;
  script: string;
}

/** Everything the browser needs from the app, in one folder of the person's data: the extension it loads and the file it
 * starts the relay with. The app's own folder is replaced by every update, so nothing here points the browser there but
 * the starter, which is written anew each time the app starts. */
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

  /** Writes the extension and lets the browser start the relay for as long as this process runs. */
  write(source: string, relay: RelayProgram): void {
    mkdirSync(this.path, { recursive: true });
    const build = copyExtension(source, this.extension);
    this.#writeStarter(relay, build);
    this.#appRuns ??= openSync(this.#running, constants.O_RDWR | constants.O_CREAT | NOBODY_ELSE);
    this.#allow(`chrome-extension://${extensionId(source)}/`);
  }

  /** The browser starts no relay while the app isn't running, so nothing holds the app's files during an update. */
  close(): void {
    if (this.#appRuns === null) return;
    this.#allow();
    closeSync(this.#appRuns);
    this.#appRuns = null;
  }

  remove(): void {
    this.close();
    rmSync(this.path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  /** A relay that isn't allowed is never started; one that is missing means the app was taken out, and the extension goes too. */
  #allow(...origins: string[]): void {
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

/** Copies the extension with its build stamped into the code: a browser can run an old copy of the code under a newer
 * manifest, so only the running code can say which build it is. */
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
