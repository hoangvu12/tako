import { useId, useRef, useState, type ReactNode, type RefObject } from "react";

import { useAiOrder } from "@/lib/ai-order";
import { configuredModelInstances } from "@/lib/engine-rail";
import { modelPickerTabs } from "@/lib/model-picker-tabs";
import { useRecentModels } from "@/lib/recent-models";
import { useStarredModels } from "@/lib/starred-models";
import { phoneApp } from "@/lib/store-app";
import { SheetPush } from "@/mobile/SheetPush";
import { useStore, type Bot, type InstanceInfo, type ModelSelection } from "@/state/store";
import { useCloseWhenOff } from "@/components/organisms/app-frame/OfflineDevice";
import { ModelPickerFace, type ModelPickerFaceProps, type PickerOwnRow } from "./ModelPickerFace";
import { PickerPopover, usePickerKeys } from "./PickerPopover";

const NO_SELECTION = { instanceId: "", model: "" };
const NOTHING_PROBED: ReadonlySet<string> = new Set();

export interface ModelChooserProps extends Pick<ModelPickerFaceProps, "aiHeading" | "thinking"> {
  bot?: Bot;
  current: ModelSelection | null;
  offers?: (listed: InstanceInfo[]) => InstanceInfo[];
  ownRows?: readonly PickerOwnRow[];
  onPick: (instance: InstanceInfo, model: string) => void;
  label: string;
  title?: string;
  menuLabel: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  className: string;
  children: ReactNode;
  disabled?: boolean;
  "data-panel-action"?: string;
}

export function ModelChooser({ bot, current, offers, ownRows, aiHeading, thinking, onPick, label, title, menuLabel, buttonRef, className, children, disabled, ...rest }: ModelChooserProps) {
  const { state, dispatch, refreshInstances, refreshModels } = useStore();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const ownRef = useRef<HTMLButtonElement>(null);
  const triggerRef = buttonRef ?? ownRef;
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const phone = phoneApp();
  const { starred, toggle: toggleStarred } = useStarredModels();
  const recent = useRecentModels();
  const aiOrder = useAiOrder();

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  };
  useCloseWhenOff(open, close);
  const onSheetKey = usePickerKeys({ query, onQuery: setQuery, close: () => close(true) });
  const openMenu = () => {
    setQuery("");
    setOpen(true);
    setLoading(true);
    void refreshInstances().catch(() => {}).finally(() => setLoading(false));
  };
  const checkAgain = (instance: InstanceInfo) => {
    if (refreshing) return;
    setRefreshing(instance.instanceId);
    void refreshModels(instance.instanceId).catch(() => {}).finally(() => setRefreshing(null));
  };
  const manage = () => {
    close(false);
    dispatch({ type: "toggleAppSettings", open: true, section: "engines" });
  };

  const configured = configuredModelInstances(state.instances, current?.instanceId);
  const tabs = modelPickerTabs({
    instances: state.instances, listed: offers ? offers(configured) : configured, selection: current ?? NO_SELECTION,
    ...(bot ? { bot: { name: bot.name, selection: bot.modelSelection } } : {}), query, probing: NOTHING_PROBED, loading, refreshing,
    starred, recent, order: aiOrder.order,
  });

  const face = (
    <ModelPickerFace
      tabs={tabs}
      query={query}
      bot={bot}
      ownRows={ownRows?.map((row) => ({ ...row, onPick: () => { row.onPick(); close(!phone); } }))}
      aiHeading={aiHeading}
      thinking={thinking}
      idPrefix={menuId}
      onQuery={setQuery}
      onPick={(instance, picked) => { onPick(instance, picked); close(!phone); }}
      onToggleStar={toggleStarred}
      onReorder={aiOrder.reorder}
      onSetUp={phone ? undefined : manage}
      onCheckAgain={checkAgain}
      onMore={phone ? undefined : manage}
    />
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        {...rest}
        aria-label={label}
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-owns={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            close(false);
          } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !open) {
            event.preventDefault();
            openMenu();
          }
        }}
        className={className}
      >
        {children}
      </button>
      {phone ? (
        <SheetPush open={open} onClose={() => close(false)} title={menuLabel} flush>
          <div data-model-picker-content="" data-presented="" onKeyDown={onSheetKey} className="flex min-h-0 flex-1 flex-col">{face}</div>
        </SheetPush>
      ) : (
        <PickerPopover open={open} anchor={triggerRef} menuRef={menuRef} id={menuId} label={menuLabel} query={query} onQuery={setQuery} onClose={close}>
          {face}
        </PickerPopover>
      )}
    </>
  );
}
