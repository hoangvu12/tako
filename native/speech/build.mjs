import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildRustProgram } from "../rust-program.mjs";

const VERSION = "1";
const TINYASR = {
  url: "https://github.com/hoangvu12/tako-hear/releases/download/v1.0.0/tako-hear-1.0.0-source.tar.gz",
  sha256: "100e28cc45476fcb791d2b3a0b946c4cc2543829ea3a789e5ca7b7ca8fc9c4b0",
};

const native = path.join(import.meta.dirname, ".."), dist = path.join(native, "..", "dist-native");
const archive = path.join(dist, path.basename(TINYASR.url)), unpacked = path.join(dist, "tinyasr");
const tar = (cwd, ...given) => execFileSync(process.platform === "win32" ? path.join(process.env.SystemRoot, "System32", "tar.exe") : "tar", given, { cwd, stdio: "inherit" });

const bytes = Buffer.from(await (await fetch(TINYASR.url)).arrayBuffer());
if (createHash("sha256").update(bytes).digest("hex") !== TINYASR.sha256) throw new Error("the source of TinyASR is not the one expected");
rmSync(unpacked, { recursive: true, force: true });
mkdirSync(unpacked, { recursive: true });
writeFileSync(archive, bytes);
tar(dist, "-xzf", path.basename(archive), "--strip-components=1", "-C", "tinyasr");
if (!existsSync(path.join(unpacked, "vendor", "tinyasr", "Cargo.toml"))) throw new Error("the source of TinyASR is not where it was");

buildRustProgram({ folder: "speech", version: VERSION, about: "Tako's program that finds the speech in a recording and its language, with TinyASR. GNU GPL, version 3 or later; its source is handed out beside it." });

const name = `speech-${VERSION}-source`, source = path.join(dist, name);
rmSync(source, { recursive: true, force: true });
mkdirSync(path.join(source, "native"), { recursive: true });
for (const one of ["speech", "rust-program.mjs", "licences.mjs"]) cpSync(path.join(native, one), path.join(source, "native", one), { recursive: true });
copyFileSync(archive, path.join(source, path.basename(archive)));
tar(dist, "-czf", path.join("speech", `${name}.tar.gz`), name);
