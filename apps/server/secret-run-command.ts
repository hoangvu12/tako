import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeFileAtomicIfChanged } from "./atomic.ts";

export const SECRET_RUN_COMMAND = "tako-secret";
export const RETIRED_SECRET_RUN_COMMAND = "dusk-secret";
export const TAKO_COMMAND = "tako";

export function installShellCommand(dir: string, name: string, script: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o755 });
  const asNode = process.versions.electron ? "ELECTRON_RUN_AS_NODE=1 " : "";
  if (process.platform === "win32") {
    writeFileSync(join(dir, `${name}.cmd`), `@echo off\r\nsetlocal\r\n${asNode ? "set ELECTRON_RUN_AS_NODE=1\r\n" : ""}"${process.execPath}" "${script}" %*\r\n`);
    return;
  }
  const quoted = (path: string) => `'${path.replace(/'/g, "'\\''")}'`;
  writeFileSync(join(dir, name), `#!/bin/sh\n${asNode}exec ${quoted(process.execPath)} ${quoted(script)} "$@"\n`, { mode: 0o755 });
}

export function removeShellCommand(dir: string, name: string): void {
  for (const file of [name, `${name}.cmd`]) rmSync(join(dir, file), { force: true });
}

export function secretRunTokenFile(dataDir: string, botId: string, threadId: string): string {
  const digest = createHash("sha256").update(`${botId}\0${threadId}`).digest("hex").slice(0, 24);
  return join(dataDir, "placeholder-tokens", digest, "token");
}

export const takoTokenFile = (dataDir: string, botId: string, threadId: string): string => join(dirname(secretRunTokenFile(dataDir, botId, threadId)), TAKO_COMMAND);

export function writeSecretRunToken(file: string, token: string): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomicIfChanged(file, token, { mode: 0o600, durable: false });
}

export function secretRunEnv(run: { url: string; tokenFile: string } | undefined): Record<string, string> {
  return run ? { DUSK_PLACEHOLDER_URL: run.url, DUSK_PLACEHOLDER_FILE: run.tokenFile } : {};
}

export function takoCliEnv(run: { url: string; tokenFile: string } | undefined): Record<string, string> {
  return run ? { DUSK_TAKO_URL: run.url, DUSK_TAKO_FILE: run.tokenFile } : {};
}

export const shellCommandFolders = (...runs: Array<{ tokenFile: string; commandDir: string } | undefined>): string[] =>
  [...new Set(runs.flatMap((run) => (run ? [dirname(run.tokenFile), run.commandDir] : [])))];
