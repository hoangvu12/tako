import type { InstanceInfo } from "@/state/store";

export function addedServers(instances: readonly InstanceInfo[]): Array<InstanceInfo & { url?: string }> {
  return instances.filter((instance) => instance.driverKind === "openai-compat" && instance.instanceId.startsWith("openai-compat-"));
}
