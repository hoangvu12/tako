import { type InstanceInfo } from "@/state/store";
import { isApiKeyEngine } from "@/lib/engine-needs";
import { accountGroupOf } from "./EngineAccounts";

export function listedEngines(instances: readonly InstanceInfo[]): InstanceInfo[] {
  return instances.filter((i) => i.cli !== undefined || i.cliDefault !== undefined || i.snapshot.state === "unavailable" || isApiKeyEngine(i));
}

export function enginePageOf(instances: readonly InstanceInfo[], instance: InstanceInfo): { page: string; title: string } {
  const group = accountGroupOf(instance);
  const row = (group && listedEngines(instances).find((each) => accountGroupOf(each) === group)) || instance;
  return { page: `engine:${row.instanceId}`, title: row.displayName };
}
