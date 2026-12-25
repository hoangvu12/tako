import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserBundleSpec } from "../apps/server/browser-bundle-release.ts";
import { releaseBytes } from "./prepare-browser.mjs";

const native = fileURLToPath(new URL("../dist-native/", import.meta.url));
const directory = join(native, "agent-browser");
const { engine } = browserBundleSpec("linux-x64");

const bytes = await releaseBytes(engine, process.env.TAKO_BROWSER_ARCHIVE_DIR ?? join(native, "browser-archives"));
rmSync(directory, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, "agent-browser"), bytes, { mode: 0o755 });
console.log(`agent-browser ${engine.version} ready for the Linux packages`);
