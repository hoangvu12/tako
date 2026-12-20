import { delimiter } from "node:path";
import { homedir, userInfo } from "node:os";
import { z } from "zod";

import type { DeviceLink } from "./device-link/link.ts";
import { DeviceLinkError, linkRoute } from "./device-link/route.ts";
import { RUN_COMMAND_MAX_SECONDS } from "./drivers/agents-device-tools.ts";
import { createSealer } from "./home/seal.ts";
import { commandEnvironment, runProcess, shellInvocation } from "./host-shell-mcp.ts";
import type { CommandSecrets } from "./host/vault-placeholders.ts";
import { PLACEHOLDER_VALUES_ENV } from "./placeholder-guard.ts";

const COMMAND_LIMIT = 20_000;
const MASK = "••••••";

const sealedSecrets = z.object({ key: z.string(), sealed: z.string() });
const commandSecrets = z.object({ values: z.record(z.string(), z.string()), mask: z.array(z.string()) });

export const runCommandRoute = linkRoute("run-command",
  z.object({ command: z.string().min(1).max(COMMAND_LIMIT), timeoutSeconds: z.number().int().min(1).max(RUN_COMMAND_MAX_SECONDS), secrets: sealedSecrets.optional() }),
  z.object({ exitCode: z.number().nullable(), stdout: z.string(), stderr: z.string(), timedOut: z.boolean() }));

const commandKeyRoute = linkRoute("run-command-key", z.object({}), z.object({ key: z.string() }));

const sealer = createSealer();

export async function sealForDevice(link: Pick<DeviceLink, "call">, deviceId: string, secrets: CommandSecrets): Promise<z.infer<typeof sealedSecrets>> {
  const { key } = await link.call(deviceId, commandKeyRoute, {}, { timeoutMs: 10_000 });
  return { key: sealer.publicKey, sealed: sealer.seal(secrets, key) };
}

function terminalShell(command: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv, loginShell: string | null): { file: string; args: string[] } {
  if (platform === "win32") return shellInvocation(command, platform, env);
  return { file: loginShell || "/bin/sh", args: ["-lc", command] };
}

function commandDirFirst(command: string, shell: string, commandDir: string): string {
  if (/(?:^|\/)fish$/.test(shell)) return `set -gx PATH '${commandDir.replace(/[\\']/g, "\\$&")}' $PATH; ${command}`;
  return `PATH='${commandDir.replace(/'/g, "'\\''")}':"$PATH"; export PATH; ${command}`;
}

function masked(text: string, forms: readonly string[]): string {
  return [...forms].sort((a, b) => b.length - a.length).reduce((out, form) => out.split(form).join(MASK), text);
}

function withSecrets(env: NodeJS.ProcessEnv, secrets: CommandSecrets, commandDir: string): NodeJS.ProcessEnv {
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  return { ...env, [pathKey]: [commandDir, env[pathKey]].filter(Boolean).join(delimiter), [PLACEHOLDER_VALUES_ENV]: JSON.stringify(secrets) };
}

export function serveDeviceCommands(link: Pick<DeviceLink, "handle">, commandDir: string): void {
  link.handle(commandKeyRoute, async () => ({ key: sealer.publicKey }));
  link.handle(runCommandRoute, async ({ command, timeoutSeconds, secrets: sealed }) => {
    let secrets: CommandSecrets = { values: {}, mask: [] };
    if (sealed) {
      try {
        secrets = commandSecrets.parse(sealer.open(sealed.sealed, sealed.key));
      } catch {
        throw new DeviceLinkError(400, "The command's secrets were not sealed for this device, so nothing was run.");
      }
    }
    const base = commandEnvironment(process.env);
    const env = sealed ? withSecrets(base, secrets, commandDir) : base;
    const shell = userInfo().shell;
    const posix = process.platform !== "win32";
    const { file, args } = terminalShell(sealed && posix ? commandDirFirst(command, shell || "/bin/sh", commandDir) : command, process.platform, env, shell);
    const result = await runProcess(file, args, { cwd: homedir(), env, timeoutMs: timeoutSeconds * 1000 });
    return { exitCode: result.code, stdout: masked(result.stdout, secrets.mask), stderr: masked(result.stderr, secrets.mask), timedOut: result.timedOut };
  });
}
