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

export function persistedComputerSelectionMatches({
  computer,
  cloudBackend,
  persistedBot,
}: {
  computer: Bot["computer"];
  cloudBackend: NonNullable<Bot["cloudBackend"]>;
  persistedBot: Pick<Bot, "computer" | "cloudBackend">;
}): boolean {
  return persistedBot.computer === computer
    && (persistedBot.cloudBackend ?? "vps") === cloudBackend;
}
