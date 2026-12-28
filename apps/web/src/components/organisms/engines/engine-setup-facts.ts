import { needsCli } from "@/lib/engine-needs";
import { installsHere } from "@/state/engine-install";
import type { InstanceInfo } from "@/state/store";

export function notInstalledYet(reason: string | undefined): boolean {
  return Boolean(reason && /CLI not found$|isn't installed, or isn't on this app's PATH|^Tako can't find Codex on this computer/.test(reason));
}

export function serverTerminal(): boolean {
  return Boolean(window.takoDesktop?.openInstallTerminal);
}

export function grokKeyInstead(instance: InstanceInfo): boolean {
  return instance.driverKind === "grokAgent" && needsCli(instance) && !installsHere(instance.install);
}
