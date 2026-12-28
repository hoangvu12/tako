import { type RefObject, type ReactNode, useState, useRef, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { MousePointer2, Crosshair, ClipboardList, Copy, ChevronLeft, MoreHorizontal, Keyboard } from "../../icons";
import { Pressable } from "@/components/atoms/Pressable";
import { type BotAvatarProps, BotAvatar } from "@/components/atoms/Avatar";
import type { ScreenControl } from "@/components/organisms/computers/ComputerFullscreen";
import { PopupsHere } from "@/components/molecules/PopupsHere";
import { windowHome } from "@/components/molecules/popup";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { readSkinChoice, THEME_SKINS } from "@/lib/skins";
import { haptic } from "../haptics";
import { safeInsetPx, useGlassPill } from "../glass/overlays";
import type { MobilePlatform } from "../platform";
import { closesOnBack } from "../back-layers";
import { QuestionGlyph, IosActivitySpinner } from "./glyphs";
import type { TakeoverMenuItem } from "./takeover-menu";
import { ROUND_GLASS, TakeoverMenuButton } from "./TakeoverMenuButton";
import { TakeoverControlButton } from "./TakeoverControlButton";
import { useTakeoverGlass } from "./use-takeover-glass";
import { useViewerKeyboardHeight } from "./use-viewer-keyboard-height";
import { UsingComputerHelpSheet } from "./UsingComputerHelpSheet";

function restoreAppearance(platform: MobilePlatform): void {
  const skin = readSkinChoice();
  const dark = document.documentElement.dataset.skin === THEME_SKINS.dark;
  platform.setStatusBar?.(dark ? "light" : "dark");
  platform.setAppearance?.(skin === THEME_SKINS.dark ? "dark" : skin === THEME_SKINS.light ? "light" : "system");
}

export function PhoneTakeoverShell({
  boxRef,
  label,
  bot,
  name,
  platform,
  landscape,
  onExit,
  frame,
  note,
  connecting = false,
  control,
  watchHint,
  onFramePointerDown,
  alert,
  toast,
  onKeyboard,
  trackpadMode = false,
  onToggleTrackpad,
  onRecenterPointer,
  onPasteFromPhone,
  onCopyToPhone,
  extraMenuItems,
  aspect = 16 / 10,
  edgeToEdge = false,
}: {
  boxRef?: RefObject<HTMLDivElement | null>;
  label: string;
  bot?: BotAvatarProps["bot"];
  name?: string;
  platform: MobilePlatform;
  landscape: boolean;
  onExit: () => void;
  frame: ReactNode;
  note?: ReactNode;
  connecting?: boolean;
  control: ScreenControl | null;
  watchHint: { count: number; shown: boolean };
  onFramePointerDown?: () => void;
  alert?: string | null;
  toast?: string | null;
  onKeyboard?: () => void;
  trackpadMode?: boolean;
  onToggleTrackpad?: () => void;
  onRecenterPointer?: () => void;
  onPasteFromPhone?: (text?: string) => void;
  onCopyToPhone?: () => void;
  extraMenuItems?: readonly TakeoverMenuItem[];
  aspect?: number;
  edgeToEdge?: boolean;
}) {
  const [helpOpen, setHelpOpen] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const setShellEl = useCallback((node: HTMLDivElement | null) => {
    shellRef.current = node;
    if (boxRef) boxRef.current = node;
  }, [boxRef]);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const helpOpenRef = useRef(helpOpen);
  helpOpenRef.current = helpOpen;
  const kbHeight = useViewerKeyboardHeight(platform);

  const openHelp = useCallback(() => {
    haptic("tap");
    setHelpOpen(true);
  }, []);

  useEffect(() => {
    if (helpOpen) restoreAppearance(platform);
    else {
      platform.setStatusBar?.("light");
      platform.setAppearance?.("dark");
    }
  }, [helpOpen, platform]);

  useEffect(() => {
    platform.orientation?.allowLandscape(true);
    const unback = platform.onBack?.(() => {
      if (helpOpenRef.current) { setHelpOpen(false); return true; }
      exitRef.current();
      return true;
    });
    const unlayer = closesOnBack(() => exitRef.current());
    return () => {
      unlayer();
      unback?.();
      platform.orientation?.allowLandscape(false);
      restoreAppearance(platform);
    };
  }, [platform]);

  const moreItems: TakeoverMenuItem[] = [
    ...(onToggleTrackpad ? [{
      key: "trackpad",
      label: t("desktopViewer.trackpadMode"),
      symbol: "cursorarrow",
      checked: trackpadMode,
      toggles: true,
      icon: <MousePointer2 size={16} />,
      onSelect: onToggleTrackpad,
    }] : []),
    ...(onRecenterPointer ? [{
      key: "recenter",
      label: t("desktopViewer.recenterPointer"),
      symbol: "scope",
      disabled: !trackpadMode,
      icon: <Crosshair size={16} />,
      onSelect: onRecenterPointer,
    }] : []),
    ...(extraMenuItems ?? []),
  ];

  const clipboardItems: TakeoverMenuItem[] = [
    ...(onPasteFromPhone ? [{
      key: "paste",
      label: t("desktopViewer.pasteFromPhone"),
      symbol: "doc.on.clipboard",
      icon: <ClipboardList size={16} />,
      onSelect: onPasteFromPhone,
    }] : []),
    ...(onCopyToPhone ? [{
      key: "copy",
      label: t("desktopViewer.copyToPhone"),
      symbol: "doc.on.doc",
      icon: <Copy size={16} />,
      onSelect: onCopyToPhone,
    }] : []),
  ];

  const displayName = bot?.name ?? name ?? "";
  const sideControl = landscape && Boolean(control);
  const backLabel = t("common.back");
  const helpLabel = t("desktopViewer.help");
  const moreLabel = t("desktopViewer.more");
  const clipboardLabel = t("desktopViewer.clipboard");
  const keyboardLabel = t("desktopViewer.keyboard");

  useTakeoverGlass(platform, shellRef, {
    control, landscape, helpOpen, moreItems, clipboardItems, onKeyboard, onExit, openHelp,
  });

  const takeoverPillOffset = (() => {
    if (landscape) return 18;
    const bar = shellRef.current?.querySelector<HTMLElement>("[data-takeover-bottom-bar]");
    if (bar) {
      const top = bar.getBoundingClientRect().top;
      if (top > 0 && top < window.innerHeight) return Math.max(18, Math.round(window.innerHeight - top + 12));
    }
    return Math.round(safeInsetPx("bottom") + kbHeight + 74);
  })();
  const pillText = !helpOpen ? (alert || toast || null) : null;
  const nativeTakeoverPill = useGlassPill(
    platform.glass,
    "bottom",
    pillText
      ? {
          id: alert ? "takeover-alert" : "takeover-toast",
          text: pillText,
          tone: alert ? "error" : "success",
          symbol: alert ? "exclamationmark.circle.fill" : "checkmark",
          offset: takeoverPillOffset,
          dark: true,
        }
      : null,
  );

  const backButton = (
    <Pressable onClick={() => { haptic("back"); onExit(); }} aria-label={backLabel} title={backLabel} data-computer-exit="" data-takeover-glass="back" className={ROUND_GLASS}>
      <ChevronLeft size={22} strokeWidth={2} />
    </Pressable>
  );
  const helpButton = (
    <Pressable onClick={openHelp} aria-label={helpLabel} title={helpLabel} data-takeover-help="" data-takeover-glass="help" className={ROUND_GLASS}>
      <QuestionGlyph />
    </Pressable>
  );
  const moreButton = moreItems.length > 0 && (
    <TakeoverMenuButton id="more" label={moreLabel} items={moreItems} platform={platform} align="end">
      <MoreHorizontal size={20} />
    </TakeoverMenuButton>
  );
  const clipboardButton = clipboardItems.length > 0 && (
    <TakeoverMenuButton id="clipboard" label={clipboardLabel} items={clipboardItems} platform={platform} side={landscape ? "bottom" : "top"} align={landscape ? "end" : "start"}>
      <ClipboardList size={19} />
    </TakeoverMenuButton>
  );
  const keyboardButton = onKeyboard && (
    <Pressable onClick={() => { haptic("tap"); onKeyboard(); }} aria-label={keyboardLabel} title={keyboardLabel} data-computer-keyboard="" data-takeover-glass="keyboard" className={ROUND_GLASS}>
      <Keyboard size={19} />
    </Pressable>
  );

  return (
    <div
      ref={setShellEl}
      role="dialog"
      aria-modal={true}
      aria-label={label}
      tabIndex={-1}
      data-computer-fullscreen=""
      data-phone-takeover=""
      style={kbHeight > 0 ? { paddingBottom: kbHeight } : undefined}
      className="fixed inset-0 z-[70] flex flex-col bg-black text-white outline-none"
    >
      <PopupsHere skin={THEME_SKINS.dark}>
        {landscape ? (
          <div
            data-computer-phone-bar=""
            className="pointer-events-none absolute inset-y-0 left-[var(--m-safe-left)] right-[var(--m-safe-right)] z-10 flex items-start justify-between px-2 py-2"
          >
            {backButton}
            <div className="flex flex-col items-end gap-2 self-stretch">
              <div className="flex items-center gap-2">
                {helpButton}
                {moreButton}
                {clipboardButton}
                {keyboardButton}
              </div>
              {sideControl && control && (
                <div data-computer-side-control="" className="mt-auto pb-1">
                  <TakeoverControlButton control={control} hint={watchHint} compact />
                </div>
              )}
            </div>
          </div>
        ) : (
          <header
            data-computer-phone-bar=""
            className="relative z-10 flex shrink-0 items-center justify-between px-4 pb-2 pt-[calc(var(--m-safe-top)+6px)]"
          >
            {backButton}

            {(bot || displayName) && (
              <div data-takeover-identity="" className="pointer-events-none absolute inset-x-[112px] bottom-2 flex h-11 items-center justify-center gap-2">
                {bot && <BotAvatar bot={bot} size={24} animated={false} trackPointer={false} />}
                {displayName && <span className="truncate text-title font-semibold tracking-[-0.015em] text-white">{displayName}</span>}
              </div>
            )}

            <div className="flex items-center gap-2.5">
              {helpButton}
              {moreButton}
            </div>
          </header>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden [container-type:size]">
          {frame ? (
            <div
              data-computer-frame=""
              className={cn("relative overflow-hidden bg-black", edgeToEdge ? "size-full" : "")}
              style={edgeToEdge ? undefined : { width: `min(100cqw, calc(100cqh * ${aspect}))`, aspectRatio: String(aspect) }}
              onPointerDown={onFramePointerDown}
            >
              {frame}
            </div>
          ) : note ? (
            <div data-computer-note="" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">{note}</div>
          ) : null}

          {connecting && (
            <div data-takeover-connecting="" role="status" className="pointer-events-none absolute inset-0 z-[5] flex flex-col items-center justify-center gap-3 bg-black">
              <IosActivitySpinner size={24} />
              <span className="text-lead leading-5 text-white/85">{t("desktopViewer.connectingShort")}</span>
            </div>
          )}

          {alert && (
            <p role="alert" className={cn(nativeTakeoverPill ? "sr-only" : "takeover-glass absolute inset-x-4 top-2 z-20 mx-auto w-fit max-w-[90%] rounded-full px-3.5 py-1.5 text-center text-label text-[#ff6961]")}>
              {alert}
            </p>
          )}

          {toast && !alert && (
            <p role="status" data-takeover-toast="" className={cn(nativeTakeoverPill ? "sr-only" : "takeover-glass pointer-events-none absolute inset-x-4 bottom-3 z-20 mx-auto w-fit max-w-[85%] rounded-full px-3.5 py-1.5 text-center text-label font-medium text-white/95")}>
              {toast}
            </p>
          )}
        </div>

        {!landscape && (
          <div
            data-takeover-bottom-bar=""
            className={cn(
              "relative z-10 flex shrink-0 items-center justify-between px-4 pt-2",
              kbHeight > 0 ? "pb-2.5" : "pb-[max(var(--m-safe-bottom),16px)]",
            )}
          >
            <div>{clipboardButton}</div>
            <div className="flex items-center gap-2.5">
              {control && <TakeoverControlButton control={control} hint={watchHint} />}
              {keyboardButton}
            </div>
          </div>
        )}
      </PopupsHere>

      {createPortal(
        <UsingComputerHelpSheet open={helpOpen} onClose={() => setHelpOpen(false)} />,
        windowHome(),
      )}
    </div>
  );
}
