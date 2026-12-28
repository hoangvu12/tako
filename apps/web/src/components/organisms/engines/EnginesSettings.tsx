import { useEffect, useState } from "react";
import { useStore, type InstanceInfo } from "@/state/store";
import { engineReady } from "./EngineLibrary";
import { inAiOrder, useAiOrder } from "@/lib/ai-order";
import { forgetAppCopySwitches } from "@/state/engine-install";
import { AccountsCard, accountGroupOf, type AccountGroup } from "./EngineAccounts";
import { EngineAdvanced } from "./EngineAdvanced";
import { EnginePages } from "./EnginePages";
import { EngineRow } from "./EngineRow";
import { DisconnectProvider, FoundProvider } from "./ProviderConnection";
import { listedEngines } from "./engine-pages";

export function EnginesSettings() {
  const { state } = useStore();
  const [autoSignInId, setAutoSignInId] = useState<string | null>(null);
  const { order: aiOrder } = useAiOrder();
  useEffect(() => forgetAppCopySwitches, []);
  const listed = listedEngines(state.instances);
  const groups = new Map<AccountGroup, InstanceInfo[]>();
  for (const instance of listed) {
    const group = accountGroupOf(instance);
    if (group) groups.set(group, [...groups.get(group) ?? [], instance]);
  }
  const groupOf = (instance: InstanceInfo) => {
    const group = accountGroupOf(instance);
    return group && groups.get(group)?.[0] === instance ? group : null;
  };
  const rows = inAiOrder(listed.filter((instance) => !accountGroupOf(instance) || groupOf(instance)), aiOrder);
  const isReady = (instance: InstanceInfo) => { const group = groupOf(instance); return group ? groups.get(group)!.some(engineReady) : engineReady(instance); };
  const renderEngine = (instance: InstanceInfo) => {
    const group = groupOf(instance);
    return group
      ? <>
        <FoundProvider instance={instance} />
        <AccountsCard group={group} accounts={groups.get(group)!}
          advanced={<><EngineAdvanced instance={instance} /><DisconnectProvider instance={instance} /></>} />
      </>
      : <EngineRow instance={instance}
        autoSignIn={autoSignInId === instance.instanceId}
        onAutoSignIn={() => setAutoSignInId((current) => current === instance.instanceId ? null : current)}
        onAntigravityAdded={setAutoSignInId} />;
  };

  return <EnginePages rows={rows} isReady={isReady} renderEngine={renderEngine} />;
}
