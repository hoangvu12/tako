import { spawn } from "node:child_process";
import { containerRuntimeStatus, type LocalVmTarget } from "../../container-computer.ts";
import { augmentedPath, resolveCliSpawn } from "../../env-path.ts";
import { boxChromeExecArgs, boxChromeRelay } from "../../vps-local.ts";

const relays = new Map<string, Promise<string>>();

async function openRelay(containerName: string): Promise<string> {
  const { runtime } = await containerRuntimeStatus();
  if (!runtime) throw new Error("No container runtime is available for the Local VM");
  const { command, args } = resolveCliSpawn(runtime, boxChromeExecArgs(containerName));
  const env = { ...process.env, PATH: augmentedPath() };
  return (await boxChromeRelay(() => spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env }))).url;
}

/** A loopback DevTools address of the Chromium inside a Local VM; connecting opens that browser when it is closed. */
export function localVmChrome({ containerName }: LocalVmTarget): Promise<string> {
  const known = relays.get(containerName);
  if (known) return known;
  const opening = openRelay(containerName);
  relays.set(containerName, opening);
  opening.catch(() => relays.delete(containerName));
  return opening;
}
