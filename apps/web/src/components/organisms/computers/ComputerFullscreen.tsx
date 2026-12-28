import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { Loader2 } from "@/icons";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { motionReduced } from "@/lib/ghost-exit";
import { PlatformContext } from "@/mobile/platform";
import { PhoneTakeoverShell } from "@/mobile/PhoneTakeoverViewer";
import type { BotAvatarProps } from "@/components/atoms/Avatar";
import { useCaptionChrome, useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { Icon } from "@/components/atoms/icons/Icon";
import { useDialogKeys } from "@/components/molecules/GrokDialog";
import "./computer-fullscreen.css";

export type ScreenControl =
  | { held: false; onTake?: () => void; busy?: boolean; /** Take control is on its way: a spinner holds the label's place. */ pending?: boolean }
  | { held: true; onDone: () => void; asked?: boolean; busy?: boolean };

const BAR = 52;
const WATCH_HINT_MS = 2500;

function useWatchHint(active: boolean) {
  const [hint, setHint] = useState<{ count: number; shown: boolean }>({ count: 0, shown: false });
  useEffect(() => {
    if (!hint.shown) return;
    const timer = setTimeout(() => setHint((previous) => ({ ...previous, shown: false })), WATCH_HINT_MS);
    return () => clearTimeout(timer);
  }, [hint]);
  const shown = active && hint.shown;
  return { count: hint.count, shown, bump: () => setHint((previous) => ({ count: previous.count + 1, shown: true })) };
}

export function ComputerFullscreen({
  label,
  bot,
  name,
  onExit,
  frame,
  connecting = false,
  control,
  toast,
  onKeyboard,
  trackpadMode,
  onToggleTrackpad,
  onRecenterPointer,
  onPasteFromPhone,
  onCopyToPhone,
  expanded = true,
  aspect = 16 / 10,
}: {
  label: string;
  bot?: BotAvatarProps["bot"];
  name?: string;
  aspect?: number;
  onExit: () => void;
  frame: ReactNode;
  connecting?: boolean;
  control: ScreenControl;
  toast?: string | null;
  onKeyboard?: () => void;
  trackpadMode?: boolean;
  onToggleTrackpad?: () => void;
  onRecenterPointer?: () => void;
  onPasteFromPhone?: () => void;
  onCopyToPhone?: () => void;
  expanded?: boolean;
}) {
  const [lastExpanded, setLastExpanded] = useState(expanded);
  const [closing, setClosing] = useState(false);
  if (lastExpanded !== expanded) {
    setLastExpanded(expanded);
    setClosing(!expanded);
  }
  const inline = !expanded && !closing;
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onExit);
  close.current = onExit;
  const mount = useRef<HTMLDivElement>(null);
  const [host] = useState(() => typeof document !== "undefined" ? document.createElement("div") : null);
  useLayoutEffect(() => {
    if (!host) return;
    host.style.display = "contents";
    (inline ? mount.current : document.body)?.append(host);
  }, [host, inline]);
  useLayoutEffect(() => () => { host?.remove(); }, [host]);
  const opened = useRef(expanded);
  useLayoutEffect(() => {
    const node = box.current;
    const wasOpen = opened.current;
    opened.current = !inline;
    if (!node || inline || (wasOpen && !closing)) return;
    const motion = growFromPlace(node, mount.current, closing);
    if (!closing) return () => motion.cancel();
    let live = true;
    motion.finished.then(() => { if (live) setClosing(false); }, () => {});
    return () => { live = false; motion.cancel(); };
  }, [inline, closing]);
  const { dragProps, noDragStyle } = useCaptionChrome();
  const macInset = useDesktopCapabilities().capabilities.windowChrome === "mac-inset";
  const exit = t("desktopViewer.exitFullscreen");
  const watching = Boolean(!control.held && control.onTake);
  const hint = useWatchHint(watching);
  const platform = useContext(PlatformContext);
  const phone = platform && !inline ? platform : null;
  const landscape = useSyncExternalStore(subscribeLandscape, isLandscape, () => false);

  const content = phone ? (
    <>
      <ComputerViewerKeys box={box} onExit={onExit} />
      <PhoneTakeoverShell
        boxRef={box}
        label={label}
        bot={bot}
        name={name}
        platform={phone}
        landscape={landscape}
        onExit={() => close.current()}
        frame={frame}
        connecting={connecting}
        control={control}
        watchHint={hint}
        onFramePointerDown={watching ? hint.bump : undefined}
        toast={toast}
        onKeyboard={onKeyboard}
        trackpadMode={trackpadMode}
        onToggleTrackpad={onToggleTrackpad}
        onRecenterPointer={onRecenterPointer}
        onPasteFromPhone={onPasteFromPhone}
        onCopyToPhone={onCopyToPhone}
        aspect={aspect}
      />
    </>
  ) : (
    <div
      ref={inline ? undefined : box}
      role={inline ? undefined : "dialog"}
      aria-modal={inline ? undefined : true}
      aria-label={label}
      tabIndex={-1}
      data-computer-fullscreen={inline ? undefined : ""}
      className={cn(inline ? "relative flex size-full flex-col outline-none" : "fixed inset-0 z-[65] flex flex-col bg-[rgb(20,20,20)] outline-none")}
    >
      {!inline && <ComputerViewerKeys box={box} onExit={onExit} />}
      {!inline && <div {...dragProps} className={cn("mr-[var(--caption-room,0px)] flex h-[max(2.75rem,var(--caption-top,0px))] shrink-0 items-center justify-end pr-2", macInset ? "pl-[88px]" : "pl-2")}>
        <button
          type="button"
          style={noDragStyle}
          onClick={() => close.current()}
          aria-label={exit}
          title={exit}
          data-computer-exit=""
          className="flex size-6 cursor-pointer items-center justify-center rounded-[6px] text-white/85 transition-[background-color,color] duration-[120ms] ease-[ease] hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white/70"
        >
          <Icon name="arrows-contract-simple" size={14} />
        </button>
      </div>}
      <div className={cn("flex min-h-0 flex-1 flex-col", !inline && "p-2")}>
        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center [container-type:size]">
          <div
            data-computer-frame=""
            className={cn("relative overflow-hidden", inline ? "size-full" : "rounded-[6px] bg-white/4")}
            style={inline ? undefined : { width: `min(100cqw, calc((100cqh - ${BAR}px) * ${aspect}))`, aspectRatio: String(aspect) }}
            onPointerDown={watching ? hint.bump : undefined}
          >
            {frame}
          </div>
          {!inline && (
            <div className="flex shrink-0 items-center justify-center" style={{ height: BAR }}>
              <ControlPill control={control} hint={hint} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
  return host ? <><div ref={mount} className="size-full" />{createPortal(content, host)}</> : content;
}

const landscapeQuery = () => typeof matchMedia === "function" ? matchMedia("(orientation: landscape)") : null;
export const subscribeLandscape = (listener: () => void) => {
  const query = landscapeQuery();
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
};
export const isLandscape = () => landscapeQuery()?.matches ?? false;

export const SCREEN_GROW_MS = 240;

function growFromPlace(node: HTMLElement, place: HTMLElement | null, closing: boolean): Animation {
  const timing: KeyframeAnimationOptions = { duration: SCREEN_GROW_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "both" };
  const rect = place?.getBoundingClientRect();
  const fade = [{ opacity: 0 }, { opacity: 1 }];
  if (motionReduced() || !rect || rect.width === 0 || rect.height === 0) return node.animate(closing ? fade.reverse() : fade, timing);
  const from = `inset(${rect.top}px ${Math.max(0, innerWidth - rect.right)}px ${Math.max(0, innerHeight - rect.bottom)}px ${rect.left}px round 12px)`;
  const frames = [{ clipPath: from, opacity: 0.6 }, { clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }];
  return node.animate(closing ? frames.reverse() : frames, timing);
}

function ComputerViewerKeys({ box, onExit }: { box: RefObject<HTMLDivElement | null>; onExit: () => void }) {
  useDialogKeys(box, onExit);
  return null;
}

function ControlPill({ control, hint }: { control: ScreenControl; hint: { count: number; shown: boolean } }) {
  const action = control.held ? control.onDone : control.onTake;
  const secondary = control.held && !control.asked;
  const status = control.held ? t("computer.inControl") : t("computer.watching");
  return (
    <div data-computer-control={control.held ? "held" : "watching"}
      className={cn("flex h-9 items-center gap-2.5 rounded-full bg-menu pl-3", action ? "pr-1" : "pr-3")}>
      <span aria-live="polite" className={cn("flex items-center gap-1.5 text-[13px] font-medium leading-[18px]", control.held ? "text-ink" : "text-ink/68")}>
        <Icon name={control.held ? "window-pointer-arrow" : "eye"} size={16} />
        <span>{status}</span>
        {hint.shown && <span className="sr-only">{t("computer.takeControlHint")}</span>}
      </span>
      {action && (
        <span className="relative inline-flex">
          {!control.held && (
            <span
              key={hint.count}
              aria-hidden="true"
              data-computer-hint={hint.shown ? "" : undefined}
              className={cn("pointer-events-none absolute inset-0 rounded-full opacity-0 shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-app)_22%,transparent),0_0_14px_3px_color-mix(in_srgb,var(--color-app)_18%,transparent)]", hint.shown && "computer-watch-hint")}
            />
          )}
          <button
            type="button"
            onClick={action}
            disabled={control.busy}
            aria-busy={control.busy || undefined}
            className={cn(
              "relative inline-flex h-[26px] cursor-pointer items-center rounded-full px-2 text-[13px] leading-[18px] transition-[background-color] duration-[120ms] ease-[ease] enabled:active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:cursor-wait disabled:opacity-60 motion-reduce:enabled:active:scale-100",
              secondary
                ? "bg-ink/[0.06] text-ink enabled:hover:bg-ink/[0.1]"
                : "bg-ink text-app enabled:hover:bg-[color-mix(in_srgb,var(--color-ink)_88.5%,var(--color-menu))]",
            )}
          >
            <span className={cn(!control.held && control.pending && "invisible")}>
              {control.held ? (control.asked ? t("computer.done") : t("computer.stopControl")) : t("computer.takeControl")}
            </span>
            {!control.held && control.pending && (
              <span data-computer-taking="" aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
                <Loader2 size={13} className="animate-spin motion-reduce:animate-none" />
              </span>
            )}
          </button>
        </span>
      )}
    </div>
  );
}
