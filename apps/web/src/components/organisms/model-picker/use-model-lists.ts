import { useEffect, useRef, useState } from "react";

import { offersLocalModels, probeLocalModels } from "@/components/organisms/engines/local-model-probe";
import { needsCli } from "@/lib/engine-needs";
import { isCustomOnly, modelsAwaitEngine } from "@/lib/engine-rail";
import { nudgeModelLists } from "@/lib/model-lists-fresh";
import { useDeviceApi } from "@/lib/other-device";
import { useStore, type InstanceInfo } from "@/state/store";

const listsModels = (instance: InstanceInfo | undefined) =>
  Boolean(instance?.snapshot.chatgptPlan || instance?.models.options.some((option) => !option.custom)) || isCustomOnly(instance);

export function useModelLists() {
  const { state, refreshInstances, refreshModels } = useStore();
  const request = useDeviceApi();
  const isReading = useRef(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [refreshFailed, setRefreshFailed] = useState<string | null>(null);
  const [probing, setProbing] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => setRefreshFailed(null), [state.instances]);

  const readEveryAi = () => {
    if (isReading.current) return;
    isReading.current = true;
    setLoading(true);
    void refreshInstances({ cached: true }).finally(() => {
      isReading.current = false;
      setLoading(false);
    });
  };
  const readAgain = (instanceId: string | undefined) => {
    if (isReading.current || !instanceId) return;
    isReading.current = true;
    setRefreshing(instanceId);
    setRefreshFailed(null);
    void refreshInstances({ reportErrors: true, onlyEngine: instanceId })
      .then(() => refreshModels(instanceId))
      .catch(() => setRefreshFailed(instanceId))
      .finally(() => {
        isReading.current = false;
        setRefreshing(null);
      });
  };
  const readAsItOpens = (active: InstanceInfo | undefined) => {
    nudgeModelLists(request);
    if (listsModels(active) && !modelsAwaitEngine(active)) readEveryAi();
    else readAgain(active?.instanceId);
  };
  const lookForLocalModels = (instance: InstanceInfo) => {
    const { instanceId } = instance;
    if (!offersLocalModels(instance, instance.models.options.filter((option) => option.custom).length) || needsCli(instance) || probing.has(instanceId)) return;
    setProbing((current) => new Set(current).add(instanceId));
    void probeLocalModels(instanceId, refreshModels).then(() => setProbing((current) => new Set([...current].filter((one) => one !== instanceId))));
  };
  return { loading, refreshing, refreshFailed, probing, readAgain, readAsItOpens, lookForLocalModels };
}
