import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check } from "../../icons";

import { cn } from "@/lib/cn";
import { configuredModelInstances } from "@/lib/engine-rail";
import { t } from "@/lib/i18n";
import type { Typeahead } from "@/lib/menu-keys";
import { pickerPlacement, type PickerPlacement } from "@/lib/picker-placement";
import { simpleModelMenu } from "@/lib/simple-model-menu";
import { phoneApp } from "@/lib/store-app";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { SheetPush } from "@/mobile/SheetPush";
import { useStore, type Bot, type InstanceInfo } from "@/state/store";
import { useMenuMotion } from "../MenuMotion";
import { modelMenuKey, modelMenuPointerMove } from "../model-menu-keys";
import { SIMPLE_POPOVER_WIDTH } from "../ModelPicker";
import { SimpleModelMenu } from "../SimpleModelMenu";
import { useCloseWhenOff } from "../OfflineDevice";

export type Backup = NonNullable<Bot["fallback"]>[number];

/** As many as the server keeps for one bot. */
export const MAX_BACKUPS = 5;

const NO_SELECTION = { instanceId: "", model: "" };
export const modelKey = (instanceId: string, model: string) => `${instanceId}\u0000${model}`;
const NOTHING_PROBED: ReadonlySet<string> = new Set();

export function BackupChooser({ bot, current, exclude, onPick, label, title, buttonRef, className, children, modes, main = false, disabled, menuLabel, ...rest }: {
  bot: Bot;
  current: Backup | null;
  exclude: ReadonlySet<string>;
  onPick: (backup: Backup) => void;
  label: string;
  title?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  className: string;
  children: ReactNode;
  modes?: { current: "automatic" | "none" | null; onPick: (mode: "automatic" | "none") => void; follow?: string; none?: false };
  main?: boolean;
  disabled?: boolean;
  menuLabel?: string;
  "data-panel-action"?: string;
}) {
  const { state, dispatch, refreshInstances, refreshModels } = useStore();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [placement, setPlacement] = useState<PickerPlacement | null>(null);
  const ownRef = useRef<HTMLButtonElement>(null);
  const triggerRef = buttonRef ?? ownRef;
  const menuRef = useRef<HTMLDivElement>(null);
  const typed = useRef<Typeahead | null>(null);
  const focusOnPlace = useRef(false);
  const menuId = useId();
  const phone = phoneApp();
  const motion = useMenuMotion(open);
  const inside = useRef({ contains: (target: unknown) => [triggerRef.current, menuRef.current].some((node) => node?.contains(target as Node)) });
  usePopoverDismiss(open && !phone, inside, () => setOpen(false));

  useLayoutEffect(() => {
    if (!open || phone) return;
    const place = (event?: Event) => {
      if (event?.type === "scroll" && event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const anchor = triggerRef.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      setPlacement((locked) => pickerPlacement(anchor, { width: SIMPLE_POPOVER_WIDTH, height: menu.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight }, locked ?? undefined));
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, phone, triggerRef]);

  useEffect(() => {
    if (!open || phone || !placement || !focusOnPlace.current) return;
    focusOnPlace.current = false;
    const menu = menuRef.current;
    const target = menu?.querySelector<HTMLElement>("[data-menu-search]") ?? menu?.querySelector<HTMLElement>("[data-current-model]")
      ?? menu?.querySelector<HTMLElement>("[data-menu-row]:not(:disabled)") ?? menu;
    target?.focus({ preventScroll: true });
  }, [open, phone, placement]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  };
  useCloseWhenOff(open, close);
  const openMenu = () => {
    setQuery("");
    setExpanded(new Set());
    setPlacement(null);
    focusOnPlace.current = true;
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

  const menuFor = () => {
    const listed = configuredModelInstances(state.instances, current?.instanceId).flatMap((instance) => {
      const options = instance.models.options.filter((option) => !exclude.has(modelKey(instance.instanceId, option.id)));
      if (options.length === instance.models.options.length) return [instance];
      return options.length ? [{ ...instance, models: { ...instance.models, options } }] : [];
    });
    const built = simpleModelMenu({
      instances: state.instances, listed, selection: current ?? NO_SELECTION,
      bot: { name: bot.name, selection: bot.modelSelection }, query, expanded, probing: NOTHING_PROBED, loading, refreshing,
    });
    const groups = main ? built.groups : built.groups.map((group) => group.instance.instanceId === bot.modelSelection.instanceId
      ? { ...group, note: t("botPanel.backups.sameAccount") } : group);
    return { ...built, groups, ...(current ? {} : { current: null }) };
  };

  const onMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return;
    if (event.key !== "Escape") return modelMenuKey(event, { query, typed, close: () => close(true) });
    event.preventDefault();
    event.stopPropagation();
    if (query) setQuery("");
    else close(true);
  };

  const choices = () => (
    <SimpleModelMenu
      menu={menuFor()}
      query={query}
      bot={bot}
      botModel={{ label: "", title: "" }}
      idPrefix={menuId}
      onQuery={setQuery}
      onPick={(instance, model) => {
        onPick({ instanceId: instance.instanceId, model });
        close(!phone);
      }}
      onPickCurrent={() => close(!phone)}
      onFollowBot={() => close(!phone)}
      onToggle={(instance) => setExpanded((shown) => {
        const next = new Set(shown);
        if (!next.delete(instance.instanceId)) next.add(instance.instanceId);
        return next;
      })}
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
        <SheetPush open={open} onClose={() => close(false)} title={menuLabel ?? t("botPanel.backups.choose")} flush>
          <div data-model-picker-content="" data-presented="" className="flex min-h-0 flex-1 flex-col">
            {choices()}
          </div>
        </SheetPush>
      ) : motion.shown && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          data-backup-menu
          role="dialog"
          aria-label={menuLabel ?? t("botPanel.backups.choose")}
          aria-modal="false"
          tabIndex={-1}
          {...motion.exitProps}
          onKeyDown={onMenuKey}
          onPointerMove={modelMenuPointerMove}
          style={{
            position: "fixed",
            left: placement?.left ?? 0,
            top: placement?.top,
            bottom: placement?.bottom,
            width: placement?.width ?? SIMPLE_POPOVER_WIDTH,
            maxHeight: placement?.maxHeight,
            transformOrigin: placement?.origin,
            visibility: placement ? undefined : "hidden",
          }}
          className={cn("menu-surface z-[80] flex flex-col overflow-hidden", motion.className)}
        >
          {modes && (
            <div className="flex flex-col p-1 pb-0" data-backup-modes="">
              {(modes.none === false ? ["automatic"] as const : ["automatic", "none"] as const).map((mode) => (
                <button key={mode} type="button" data-menu-row="" data-backup-mode={mode} aria-pressed={modes.current === mode}
                  onClick={() => { modes.onPick(mode); close(true); }}
                  className="flex min-h-8 items-center gap-2 rounded-[8px] px-2.5 text-left text-[13px] text-ink hover:bg-ink/[0.06] focus-visible:bg-ink/[0.06] focus-visible:outline-none">
                  <span className="min-w-0 flex-1">
                    <span className="block">{mode === "automatic" && modes.follow ? modes.follow : t(mode === "automatic" ? "botPanel.backupModel.automatic" : "botPanel.backupModel.none")}</span>
                    {mode === "automatic" && !modes.follow && <span className="block text-[12px] text-ink-secondary">{t("botPanel.backupModel.automaticHint")}</span>}
                  </span>
                  {modes.current === mode && <Check size={14} aria-hidden="true" className="shrink-0" />}
                </button>
              ))}
            </div>
          )}
          {choices()}
        </div>,
        document.body,
      )}
    </>
  );
}
