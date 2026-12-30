import { useState, type ReactNode, type RefObject } from "react";

import { useAiOrder } from "@/lib/ai-order";
import { configuredModelInstances } from "@/lib/engine-rail";
import { modelPickerTabs } from "@/lib/model-picker-tabs";
import { useRecentModels } from "@/lib/recent-models";
import { useStarredModels } from "@/lib/starred-models";
import { phoneApp } from "@/lib/store-app";
import { useStore, type Bot, type InstanceInfo, type ModelSelection } from "@/state/store";
import { usePicker, type PickerButton } from "@/components/molecules/PickerFrame";
import { ModelPickerFace, type ModelPickerFaceProps, type PickerOwnRow } from "./ModelPickerFace";
import { PickerPopover } from "./PickerPopover";

const NO_SELECTION = { instanceId: "", model: "" };
const NOTHING_PROBED: ReadonlySet<string> = new Set();

export interface ModelChooserProps extends Pick<ModelPickerFaceProps, "aiHeading" | "thinking"> {
  bot?: Bot;
  current: ModelSelection | null;
  offers?: (listed: InstanceInfo[]) => InstanceInfo[];
  ownRows?: readonly PickerOwnRow[];
  onPick: (instance: InstanceInfo, model: string) => void;
  menuLabel: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  children: (button: PickerButton) => ReactNode;
}

export function ModelChooser({ bot, current, offers, ownRows, aiHeading, thinking, onPick, menuLabel, buttonRef, children }: ModelChooserProps) {
  const { state, dispatch, refreshInstances, refreshModels } = useStore();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [refreshFailed, setRefreshFailed] = useState<string | null>(null);
  const phone = phoneApp();
  const { starred, toggle: toggleStarred } = useStarredModels();
  const recent = useRecentModels();
  const aiOrder = useAiOrder();

  const { button, frame, close } = usePicker({
    button: buttonRef,
    onOpen: () => {
      setQuery("");
      setLoading(true);
      setRefreshFailed(null);
      void refreshInstances().catch(() => {}).finally(() => setLoading(false));
    },
  });
  const checkAgain = (instance: InstanceInfo) => {
    if (refreshing) return;
    setRefreshing(instance.instanceId);
    setRefreshFailed(null);
    void refreshModels(instance.instanceId).catch(() => setRefreshFailed(instance.instanceId)).finally(() => setRefreshing(null));
  };
  const manage = () => {
    close(false);
    dispatch({ type: "toggleAppSettings", open: true, section: "engines" });
  };

  const configured = configuredModelInstances(state.instances, current?.instanceId);
  const tabs = modelPickerTabs({
    instances: state.instances, listed: offers ? offers(configured) : configured, selection: current ?? NO_SELECTION,
    ...(bot ? { bot: { name: bot.name, selection: bot.modelSelection } } : {}), query, probing: NOTHING_PROBED, loading, refreshing, refreshFailed,
    starred, recent, order: aiOrder.order,
  });

  return (
    <>
      {children(button)}
      <PickerPopover {...frame} label={menuLabel} query={query} onQuery={setQuery}>
        <ModelPickerFace
          tabs={tabs}
          query={query}
          bot={bot}
          ownRows={ownRows?.map((row) => ({ ...row, onPick: () => { row.onPick(); close(true); } }))}
          aiHeading={aiHeading}
          thinking={thinking}
          onQuery={setQuery}
          onPick={(instance, picked) => { onPick(instance, picked); close(true); }}
          onToggleStar={toggleStarred}
          onReorder={aiOrder.reorder}
          onSetUp={phone ? undefined : manage}
          onCheckAgain={checkAgain}
          onMore={phone ? undefined : manage}
        />
      </PickerPopover>
    </>
  );
}
