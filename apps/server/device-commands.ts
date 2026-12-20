import { createHash, randomBytes, randomUUID } from "node:crypto";
import { delimiter } from "node:path";
import { homedir, userInfo } from "node:os";
import { z } from "zod";

import type { DeviceLink } from "./device-link/link.ts";
import { DeviceLinkError, linkRoute } from "./device-link/route.ts";
import { RUN_COMMAND_MAX_SECONDS } from "./drivers/agents-device-tools.ts";
import { createSealer } from "./home/seal.ts";
import { commandEnvironment, runProcess, shellInvocation } from "./host-shell-mcp.ts";
import { secretRunRequest, type CommandSecrets } from "./host/vault-placeholders.ts";
import { SHAPED } from "./placeholder-guard.ts";
import { mapStrings, placeholdersIn } from "./secret-placeholders.ts";

const COMMAND_LIMIT = 20_000;
const MASK = "••••••";
const SEALED_FOR_MS = 120_000;
const CLOCK_SKEW_MS = 10 * 60_000;

export const OLDER_DEVICE = "That device runs an older dusk that can't take saved secrets, so nothing was run. Update dusk there, then try again.";

const sealedSecrets = z.object({ from: z.string(), to: z.string(), sealed: z.string() });
const sealedPayload = z.object({
  device: z.string(), commandId: z.string(), command: z.string(), issuedAt: z.number(),
  secrets: z.record(z.string(), z.object({ value: z.string(), mask: z.array(z.string()) })),
});

export const runCommandRoute = linkRoute("run-command",
  z.object({ command: z.string().min(1).max(COMMAND_LIMIT), timeoutSeconds: z.number().int().min(1).max(RUN_COMMAND_MAX_SECONDS), secrets: sealedSecrets.optional() }),
  z.object({ exitCode: z.number().nullable(), stdout: z.string(), stderr: z.string(), timedOut: z.boolean() }));

export const commandKeyRoute = linkRoute("run-command-key", z.object({}), z.object({ key: z.string() }));

type Ran = z.output<typeof runCommandRoute.output>;
type Answer = { status: number; body: Record<string, unknown> };

const senderSealer = createSealer();

const digest = (command: string): string => createHash("sha256").update(command).digest("hex");

export async function runOnDevice(link: Pick<DeviceLink, "call">, deviceId: string, input: { command: string; timeoutSeconds: number }, secrets: CommandSecrets | null, timeoutMs: number): Promise<Ran> {
  if (!secrets) return link.call(deviceId, runCommandRoute, input, { timeoutMs });
  let key: string;
  try {
    ({ key } = await link.call(deviceId, commandKeyRoute, {}, { timeoutMs: 10_000 }));
  } catch (error) {
    if (error instanceof DeviceLinkError && error.status === 404) throw new DeviceLinkError(426, OLDER_DEVICE);
    throw error;
  }
  const payload: z.input<typeof sealedPayload> = { device: deviceId, commandId: randomUUID(), command: digest(input.command), issuedAt: Date.now(), secrets };
  return link.call(deviceId, runCommandRoute, { ...input, secrets: { from: senderSealer.publicKey, to: key, sealed: senderSealer.seal(payload, key) } }, { timeoutMs });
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

const bearer = (authorization: string | undefined): string => /^Bearer (\S+)$/.exec(authorization ?? "")?.[1] ?? "";

export function serveDeviceCommands(link: Pick<DeviceLink, "handle" | "id">, place: { commandDir: string; url: string }) {
  const sealer = createSealer();
  const used = new Map<string, number>();
  const held = new Map<string, CommandSecrets>();

  function opened(sealed: z.infer<typeof sealedSecrets>, command: string): CommandSecrets {
    const refuse = (why: string) => new DeviceLinkError(409, `${why}, so nothing was run.`);
    if (sealed.to !== sealer.publicKey) throw refuse("The command's secrets were sealed for another key of this device, which restarted since");
    let payload: z.infer<typeof sealedPayload>;
    try {
      payload = sealedPayload.parse(sealer.open(sealed.sealed, sealed.from));
    } catch {
      throw refuse("The command's secrets could not be opened on this device");
    }
    const now = Date.now();
    for (const [id, until] of used) if (until <= now) used.delete(id);
    if (payload.device !== link.id) throw refuse("The command's secrets were sealed for another device");
    if (payload.command !== digest(command)) throw refuse("The command's secrets were sealed for another command");
    if (Math.abs(now - payload.issuedAt) > CLOCK_SKEW_MS) throw refuse("The command's secrets were sealed more than 10 minutes away from this device's clock");
    if (used.has(payload.commandId)) throw refuse("The command's secrets were already used once");
    used.set(payload.commandId, Math.max(payload.issuedAt + CLOCK_SKEW_MS, now + SEALED_FOR_MS));
    return payload.secrets;
  }

  link.handle(commandKeyRoute, async () => ({ key: sealer.publicKey }));
  link.handle(runCommandRoute, async ({ command, timeoutSeconds, secrets: sealed }) => {
    const secrets = sealed ? opened(sealed, command) : null;
    const token = secrets ? randomBytes(32).toString("hex") : null;
    let env = commandEnvironment(process.env);
    let line = command;
    let expiry: NodeJS.Timeout | undefined;
    if (secrets && token) {
      held.set(token, secrets);
      expiry = setTimeout(() => held.delete(token), timeoutSeconds * 1000);
      const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
      env = { ...env, [pathKey]: [place.commandDir, env[pathKey]].filter(Boolean).join(delimiter), DUSK_PLACEHOLDER_URL: place.url, DUSK_PLACEHOLDER_TOKEN: token };
      if (process.platform !== "win32") line = commandDirFirst(command, userInfo().shell || "/bin/sh", place.commandDir);
    }
    try {
      const { file, args } = terminalShell(line, process.platform, env, userInfo().shell);
      const result = await runProcess(file, args, { cwd: homedir(), env, timeoutMs: timeoutSeconds * 1000 });
      const mask = [...Object.values(secrets ?? {}).flatMap((secret) => secret.mask), ...(token ? [token] : [])];
      return { exitCode: result.code, stdout: masked(result.stdout, mask), stderr: masked(result.stderr, mask), timedOut: result.timedOut };
    } finally {
      clearTimeout(expiry);
      if (token) held.delete(token);
    }
  });

  return {
    holds: (authorization: string | undefined): boolean => held.has(bearer(authorization)),
    secretRun(authorization: string | undefined, raw: unknown): Answer {
      const secrets = held.get(bearer(authorization));
      const parsed = secretRunRequest.safeParse(raw);
      if (!secrets || !parsed.success) return { status: 400, body: { error: "tako-secret sent a command this device can't read." } };
      const shapes = placeholdersIn(JSON.stringify(parsed.data));
      const missing = shapes.find((shape) => !Object.hasOwn(secrets, shape));
      if (missing) return { status: 400, body: { error: `${missing} was not sent with this command, so nothing was run.` } };
      const swapped = mapStrings(parsed.data, (text) => text.replace(SHAPED, (shape) => secrets[shape]!.value)) as typeof parsed.data;
      return { status: 200, body: { argv: swapped.argv, env: swapped.env, mask: shapes.flatMap((shape) => secrets[shape]!.mask) } };
    },
  };
}
