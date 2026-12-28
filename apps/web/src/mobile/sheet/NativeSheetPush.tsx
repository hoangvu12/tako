import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/i18n";
import { wakeSystemControls } from "@/lib/system-control";
import { useSheetPushDepth, sheetStep, BAR_RANK, useNativeBar, PushDepthContext } from "../chrome";
import { prefersReducedMotion } from "../motion";
import { type PushedPage, popNativePage, pushNativePage, dropNativePage } from "../native-push";
import type { MobileChrome } from "../platform";
import { closesOnBack } from "../back-layers";
import { PopupsHere } from "@/components/molecules/PopupsHere";
import { PushSettledContext } from "./push-settled";
import type { SheetPushProps } from "../SheetPush";
import { useScrolledUnderBar, BarEdge, PushBody } from "./sheet-parts";
import { barActions, barActionPresses } from "./sheet-bar";
import { windowHome } from "@/components/molecules/popup";

const NATIVE_PUSH_SETTLE_MS = 380;

export function NativeSheetPush({
  chrome,
  open,
  onClose,
  title,
  label,
  children,
  pageId,
  bodyClassName,
  flush = false,
  bare = false,
  actions,
  primaryAction,
  swipeBack = true,
  onBack,
  contentRef,
}: SheetPushProps & { chrome: MobileChrome }) {
  const parentDepth = useSheetPushDepth();
  const nextDepth = parentDepth + 1;
  const [shown, setShown] = useState(false);
  const [settled, setSettled] = useState(false);
  const { scrolled, onScrollCapture, startAtTop } = useScrolledUnderBar();
  const pushedRef = useRef<PushedPage | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const backRef = useRef(onBack ?? onClose);
  backRef.current = onBack ?? onClose;

  useEffect(() => {
    const clearSettleTimer = () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
    clearSettleTimer();
    if (!open) {
      setSettled(false);
      const active = document.activeElement;
      if (active instanceof HTMLElement && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
        active.blur();
      }
      const pushed = pushedRef.current;
      if (!pushed) {
        setShown(false);
        wakeSystemControls();
        return;
      }
      pushed.forget();
      pushedRef.current = null;
      sheetStep(() => popNativePage(chrome, pushed.token, () => setShown(false)));
      return;
    }

    let live = true;
    setSettled(false);
    sheetStep(async () => {
      if (pushedRef.current) return;
      const outcome = await pushNativePage(chrome, {
        live: () => live,
        show: (pushed) => {
          pushedRef.current = pushed;
          setShown(true);
        },
        withdraw: (pushed, why) => {
          if (why === "uncommitted" && pushedRef.current !== pushed) return;
          pushedRef.current = null;
          setShown(false);
          if (why === "uncommitted") wakeSystemControls();
        },
        popped: () => {
          clearSettleTimer();
          pushedRef.current = null;
          setSettled(false);
          setShown(false);
          closeRef.current();
        },
      });
      if (!live || outcome === "withdrawn") return;
      if (outcome === "shown" || prefersReducedMotion()) {
        setSettled(true);
        return;
      }
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        if (live) setSettled(true);
      }, NATIVE_PUSH_SETTLE_MS);
    });
    return () => { live = false; clearSettleTimer(); };
  }, [open, chrome]);

  useEffect(() => () => {
    const pushed = pushedRef.current;
    pushedRef.current = null;
    if (!pushed) return;
    pushed.forget();
    dropNativePage(chrome, pushed.token);
  }, [chrome]);

  useEffect(() => { startAtTop(); }, [startAtTop, open, shown, title]);

  useEffect(() => {
    if (!open) return;
    return closesOnBack(() => backRef.current());
  }, [open]);

  const handleBack = useCallback(() => backRef.current(), []);
  const leadingId = onBack && !swipeBack ? "stepBack" : "back";
  const rank = BAR_RANK.sheetPushed + nextDepth * 0.01;
  useNativeBar(rank, !bare && shown ? {
    title: title || undefined,
    leading: [{ id: leadingId, symbol: "chevron.backward", label: t("mobile.sheet.back") }],
    trailing: [
      ...barActions(actions),
      ...(primaryAction ? [{ id: "primary", title: primaryAction.label, label: primaryAction.label, role: primaryAction.role ?? ("confirm" as const), disabled: primaryAction.disabled }] : []),
    ],
  } : null, {
    back: handleBack,
    stepBack: handleBack,
    ...(primaryAction ? { primary: primaryAction.onPress } : {}),
    ...barActionPresses(actions),
  });

  if (!shown) return null;

  return createPortal(
    <PushDepthContext.Provider value={nextDepth}>
      <PushSettledContext.Provider value={settled}>
        <div
          ref={contentRef}
          role="dialog"
          aria-modal="true"
          aria-label={label ?? title}
          data-phone-pushed-page={pageId ?? ""}
          data-phone-bot-page={pageId || undefined}
          style={{ zIndex: 60 + nextDepth * 2 }}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); handleBack(); } }}
          onScrollCapture={onScrollCapture}
          className="fixed inset-0 flex flex-col bg-(--m-sheet-page) outline-none"
        >
          <PopupsHere>
            {bare ? (
              children
            ) : (
              <>
                <BarEdge scrolled={scrolled} />
                <PushBody flush={flush} underBar className={bodyClassName}>{children}</PushBody>
              </>
            )}
          </PopupsHere>
        </div>
      </PushSettledContext.Provider>
    </PushDepthContext.Provider>,
    windowHome(),
  );
}
