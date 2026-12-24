// Stages the pinned agent-desktop for the Windows app: the program bots control apps on this computer with.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RELEASE = "https://github.com/vercel-labs/agent-desktop/releases/download/v1.4.1/agent-desktop-v1.4.1-x86_64-pc-windows-msvc.tar.gz";
const SHA256 = "6eedf935ad62b73bd8fe2ce029d870694455f9a0b26bc5a548d4e0eebf8a0f7d";
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist-native", "agent-desktop");

const response = await fetch(RELEASE, { signal: AbortSignal.timeout(120_000) });
if (!response.ok) throw new Error(`agent-desktop download failed: HTTP ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());
const sum = createHash("sha256").update(bytes).digest("hex");
if (sum !== SHA256) throw new Error(`agent-desktop checksum mismatch: expected ${SHA256}, got ${sum}`);
mkdirSync(out, { recursive: true });
const archive = path.join(out, "agent-desktop.tar.gz");
writeFileSync(archive, bytes);
execFileSync(path.join(process.env.WINDIR, "System32", "tar.exe"), ["-xzf", archive, "-C", out, "agent-desktop.exe"], { stdio: "inherit" });
