import { t } from "./i18n";
import type { Bot, InstanceInfo } from "@/state/store";

export function instanceSupportsLocalComputer(
  instances: InstanceInfo[],
  bot: Pick<Bot, "modelSelection">,
): boolean {
  const capabilities = instances.find(
    (instance) => instance.instanceId === bot.modelSelection.instanceId,
  )?.capabilities;
  return capabilities?.localComputerMcp === true || capabilities?.computerMcp === true;
}

/** Why a bot can't use this computer, in words for the person: what to do, never the parts underneath. */
export function localComputerDisabledReason({
  capabilities,
  providerSupportsLocal,
  device,
}: {
  capabilities: DesktopCapabilities;
  providerSupportsLocal: boolean;
  device?: { name: string } | null;
}): string | null {
  if (!providerSupportsLocal) return device ? t("computer.problem.deviceAiCannot", { device: device.name }) : t("computer.problem.localAiCannot");
  if (device) return null;
  if (capabilities.remote) return t("computer.problem.localRemoteServer");
  return capabilities.host.label === "browser" ? t("computer.problem.localNeedsApp") : null;
}
