import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, ImageOff, Link, LoaderCircle, Minus, Plus, RotateCcw } from "@/icons";
import { cn } from "@/lib/cn";
import { COPY_FEEDBACK_MS, copyText } from "@/lib/copy-text";
import { canonicalDownloadFilename } from "@/lib/download-filename";
import { t } from "@/lib/i18n";
import { placeInMessage } from "@/lib/place-in-message";
import { phoneBridge } from "@/lib/phone-bridge";
import { imeComposing } from "@/lib/send-key";
import type { Point, Size } from "@/mobile/viewers/image-gesture";
import { Icon } from "@/components/atoms/icons/Icon";
import { clampView, fitScale, pannable, wheelGesture, zoomAbout, zoomStep, type View } from "./image-zoom";
import { MENU_ITEM, MENU_SHEET } from "@/components/molecules/menu-recipe";
import type { ViewerImage } from "@/components/organisms/attachments/MessageImages";
import { PictureMarkActions, VIEWER_ROUND } from "./PictureMarkActions";
import { PictureMarkLayer } from "./PictureMarkLayer";
import { usePictureMarks } from "./PictureMarking";
import { ScrimMotion, SheetMotion, useMotionReduced } from "@/components/molecules/SheetMotion";
import { TOAST_MS } from "@/components/molecules/Toast";
import { ViewerStrip } from "./ViewerStrip";

type PreviewKeyAction = "close" | "previous" | "next" | "zoomIn" | "zoomOut" | "fit" | "actual" | "copy" | null;

function previewKeyAction(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey">, index: number, count: number): PreviewKeyAction {
  const { key } = event;
  if (key === "Escape") return "close";
  if (event.ctrlKey || event.metaKey) {
    if (key === "+" || key === "=") return "zoomIn";
    if (key === "-" || key === "_") return "zoomOut";
    if (key === "0") return "fit";
    if (key === "1") return "actual";
    if (key === "c" || key === "C") return "copy";
    return null;
  }
  if (key === "ArrowLeft" && index > 0) return "previous";
  if (key === "ArrowRight" && index < count - 1) return "next";
  return null;
}

async function pngBlob(src: string): Promise<Blob> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(t("attach.imageUnavailable"));
  const blob = await response.blob();
  if (blob.type === "image/png") return blob;
  const url = URL.createObjectURL(blob);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = document.createElement("canvas");
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(t("attach.copyImageFailed"));
    context.drawImage(picture, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob((png) => png ? resolve(png) : reject(new Error(t("attach.copyImageFailed"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function copyImage(src: string): Promise<boolean> {
  if (typeof ClipboardItem !== "function" || !navigator.clipboard?.write) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob(src) })]);
    return true;
  } catch {
    return false;
  }
}

const TOOLBAR_BUTTON = "flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors duration-[120ms] ease-out hover:bg-ink/[0.08] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-35";
const MENU_ROW = `${MENU_ITEM} text-ink hover:bg-menu-hover [&>svg]:text-ink-secondary`;
const CONTROLS_REST_MS = 1600;
const FIT_MARGIN = 64;
const PICTURE_CORNER = 8;
const STRIP_BAND = 80;
const SWIPE_SLOP = 8;
const SWIPE_COMMIT = 0.2;
const SWIPE_FLICK = 0.5;
const SWIPE_EDGE = 0.2;

const aboveFoot = (px: number): React.CSSProperties => ({ bottom: `calc(var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)) + ${px}px)` });

interface PreviewDialogProps {
  image: ViewerImage;
  images?: ViewerImage[];
  initialIndex?: number;
  onShow?: (id: string) => void;
  onClose: () => void;
}

export function AttachmentPreviewDialog(props: PreviewDialogProps) {
  const phone = phoneBridge();
  const { image, images, initialIndex = 0, onShow } = props;
  const items = useMemo(() => (images?.length ? images : [image]), [images, image]);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const [closePhone] = useState(() => () => onClose.current());
  useEffect(() => {
    phone?.view({ kind: "images", images: items, index: initialIndex, onShow }, closePhone);
  }, [phone, items, initialIndex, onShow, closePhone]);
  useEffect(() => () => phone?.dismiss?.(closePhone), [phone, closePhone]);
  return phone ? null : <PreviewDialog items={items} initialIndex={initialIndex} onShow={onShow} onClose={props.onClose} />;
}

type FeedbackKey = "attach.markUp.failed" | "attach.imageCopied" | "attach.copyImageFailed" | "attach.pathCopied" | "attach.copyPathFailed";
interface Feedback { key: FeedbackKey; failed: boolean }

function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-ink/[0.12]" />;
}

function PreviewDialog({ items, initialIndex, onShow, onClose }: Pick<PreviewDialogProps, "onShow" | "onClose"> & { items: ViewerImage[]; initialIndex: number }) {
  const [picked, setPicked] = useState(items[initialIndex]!);
  const index = Math.max(0, items.indexOf(picked));
  const current = items[index]!;
  useEffect(() => { if (current.id) onShow?.(current.id); }, [current.id, onShow]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pictureRef = useRef<HTMLImageElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const reduced = useMotionReduced();
  const [sizes, setSizes] = useState<Record<string, Size>>({});
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 });
  const [chosen, setChosen] = useState<View | null>(null);
  const [smooth, setSmooth] = useState(false);
  const [resting, setResting] = useState(false);
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; centreOffset: Point; samples: { at: number; x: number; y: number }[] } | null>(null);
  const glide = useRef<number | null>(null);
  const swipe = useRef<{ id: number; x: number; y: number; from: number; horizontal: boolean | null; samples: { at: number; x: number }[] } | null>(null);
  const snapBack = useRef<Animation | null>(null);
  const restTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copyRun = useRef(0);

  const natural = sizes[current.src];
  const loaded = Boolean(natural);
  const failed = failedSource === current.src;
  const strip = items.length > 1;
  const roomy = strip && "max-sm:hidden";
  const inMessage = placeInMessage(items, index);
  const fitted: View = { scale: natural ? fitScale(natural, { w: stage.w - FIT_MARGIN * 2, h: stage.h - FIT_MARGIN * 2 }) : 1, centreOffset: { x: 0, y: 0 } };
  const view = chosen && natural ? clampView(chosen, natural, stage) : fitted;
  const canPan = natural ? pannable(view, natural, stage) : false;

  const live = useRef({ view, natural, stage, fit: fitted.scale });
  live.current = { view, natural, stage, fit: fitted.scale };

  useLayoutEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const measure = () => setStage({ w: element.clientWidth, h: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [strip]);

  const wake = useCallback(() => {
    setResting(false);
    clearTimeout(restTimer.current);
    restTimer.current = setTimeout(() => setResting(true), CONTROLS_REST_MS);
  }, []);

  useEffect(() => {
    wake();
    return () => {
      clearTimeout(restTimer.current);
      clearTimeout(feedbackTimer.current);
      copyRun.current += 1;
      if (glide.current !== null) cancelAnimationFrame(glide.current);
    };
  }, [wake]);

  const stopGlide = () => {
    if (glide.current !== null) cancelAnimationFrame(glide.current);
    glide.current = null;
  };

  const zoomFrom = (from: View, next: View) => setChosen((was) => (was === null && next.scale === from.scale ? null : next));

  const zoomTo = (scale: number, at: Point = { x: 0, y: 0 }, animated = false) => {
    const { view: from, natural: size, stage: box, fit: floor } = live.current;
    if (!size) return;
    stopGlide();
    setSmooth(animated);
    zoomFrom(from, zoomAbout(from, scale, at, size, box, floor));
  };

  const fit = (animated = false) => {
    stopGlide();
    setSmooth(animated);
    setChosen(null);
  };

  const toggleActual = (at?: Point) => {
    if (chosen) fit(true);
    else zoomTo(1, at, true);
  };

  const fromStageCentre = (clientX: number, clientY: number): Point => {
    const box = stageRef.current?.getBoundingClientRect();
    return box ? { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 } : { x: 0, y: 0 };
  };

  const go = (next: number) => {
    if (next === index || marks?.stroke) return;
    stopGlide();
    drag.current = null;
    copyRun.current += 1;
    clearTimeout(feedbackTimer.current);
    setFeedback(null);
    setPicked(items[next]!);
    setFailedSource(null);
    setSmooth(false);
    setChosen(null);
    setMenu(null);
  };
  const latestGo = useRef(go);
  latestGo.current = go;
  const pick = useCallback((next: number) => latestGo.current(next), []);

  const swipeOffset = (event: React.PointerEvent<HTMLImageElement>) => {
    const start = swipe.current!;
    const offset = start.from + event.clientX - start.x;
    const blocked = offset > 0 ? index === 0 : index === items.length - 1;
    return { offset: blocked ? offset * SWIPE_EDGE : offset, blocked };
  };

  const settle = (picture: HTMLImageElement, from: number) => {
    picture.style.translate = "";
    if (reduced || from === 0) return;
    snapBack.current = picture.animate([{ translate: `${from}px` }, { translate: "0px" }], { duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  };

  const startSwipe = (event: React.PointerEvent<HTMLImageElement>) => {
    const picture = event.currentTarget;
    const from = Number.parseFloat(getComputedStyle(picture).translate) || 0;
    snapBack.current?.cancel();
    picture.style.translate = `${from}px`;
    picture.setPointerCapture(event.pointerId);
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from, horizontal: null, samples: [{ at: event.timeStamp, x: event.clientX }] };
  };

  const moveSwipe = (event: React.PointerEvent<HTMLImageElement>) => {
    const start = swipe.current!;
    if (start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (start.horizontal === null) {
      if (Math.hypot(dx, dy) < SWIPE_SLOP) return;
      start.horizontal = Math.abs(dx) > Math.abs(dy);
    }
    if (!start.horizontal) return;
    start.samples = [...start.samples.filter((sample) => event.timeStamp - sample.at < 100), { at: event.timeStamp, x: event.clientX }];
    event.currentTarget.style.translate = `${swipeOffset(event).offset}px`;
  };

  const endSwipe = (event: React.PointerEvent<HTMLImageElement>) => {
    const start = swipe.current!;
    if (start.id !== event.pointerId) return;
    const { offset, blocked } = start.horizontal ? swipeOffset(event) : { offset: start.from, blocked: true };
    swipe.current = null;
    const first = start.samples[0]!;
    const elapsed = event.timeStamp - first.at;
    const velocity = elapsed > 0 ? (event.clientX - first.x) / elapsed : 0;
    const flung = Math.abs(velocity) >= SWIPE_FLICK && Math.sign(velocity) === Math.sign(offset);
    if (!blocked && (Math.abs(offset) >= stage.w * SWIPE_COMMIT || flung)) {
      event.currentTarget.style.translate = "";
      go(offset < 0 ? index + 1 : index - 1);
      return;
    }
    settle(event.currentTarget, offset);
  };

  const cancelSwipe = (picture: HTMLImageElement) => {
    const start = swipe.current;
    if (!start) return;
    swipe.current = null;
    settle(picture, Number.parseFloat(picture.style.translate) || 0);
  };

  const say = (key: FeedbackKey, failed: boolean) => {
    setFeedback({ key, failed });
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback(null), failed ? TOAST_MS : COPY_FEEDBACK_MS);
  };
  const report = async (copying: Promise<boolean>, done: FeedbackKey, refused: FeedbackKey) => {
    setMenu(null);
    const run = ++copyRun.current;
    const ok = await copying;
    if (run === copyRun.current) say(ok ? done : refused, !ok);
  };
  const copy = () => report(copyImage(current.src), "attach.imageCopied", "attach.copyImageFailed");
  const copyPath = (path: string) => report(copyText(path).then((result) => result === "copied"), "attach.pathCopied", "attach.copyPathFailed");

  const onScreen = useRef<ViewerImage | null>(null);
  useEffect(() => {
    onScreen.current = current;
    return () => { onScreen.current = null; };
  }, [current]);
  const marks = usePictureMarks(current, {
    picture: pictureRef,
    natural,
    focus: () => dialogRef.current?.focus(),
    close: onClose,
    sent: () => { if (onScreen.current === current) onClose(); },
    failed: () => { if (onScreen.current === current) say("attach.markUp.failed", true); },
  });
  const behindKeyDialog = useRef(false);
  behindKeyDialog.current = Boolean(marks?.keyDialogOpen);

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (behindKeyDialog.current) return;
    if (menu && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setMenu(null);
      dialogRef.current?.focus();
      return;
    }
    if (marks?.takesKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const writing = event.target instanceof HTMLTextAreaElement;
    const keyed = writing && imeComposing(event) ? null : previewKeyAction(event, index, items.length);
    const belongsToText = writing ? keyed === "copy" || keyed === "previous" || keyed === "next" : keyed === "copy" && Boolean(window.getSelection()?.toString());
    const action = belongsToText ? null : keyed;
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      wake();
      if (action === "close") onClose();
      else if (action === "previous") go(index - 1);
      else if (action === "next") go(index + 1);
      else if (action === "zoomIn") zoomTo(zoomStep(view.scale, 1));
      else if (action === "zoomOut") zoomTo(zoomStep(view.scale, -1));
      else if (action === "fit") fit();
      else if (action === "actual") zoomTo(1);
      else void copy();
      return;
    }
    if (event.key !== "Tab") {
      event.stopPropagation();
      return;
    }
    event.stopPropagation();
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = [...dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]):not([tabindex="-1"]), textarea, [href], [tabindex]:not([tabindex="-1"])',
    )];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === dialog || document.activeElement === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const key = (event: KeyboardEvent) => onKey.current(event);
    const keepFocus = (event: FocusEvent) => {
      const dialog = dialogRef.current;
      if (dialog && !behindKeyDialog.current && !(event.target instanceof Node && dialog.contains(event.target))) dialog.focus();
    };
    window.addEventListener("keydown", key, true);
    document.addEventListener("focusin", keepFocus);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("focusin", keepFocus);
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.stopPropagation();
      const gesture = wheelGesture(event);
      if (!("zoom" in gesture) && event.target instanceof Element && event.target.closest("[data-viewer-scrolls]")) return;
      const strip = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-viewer-strip]") : null;
      if (!("zoom" in gesture) && strip) {
        if (event.deltaX) return;
        event.preventDefault();
        strip.scrollLeft -= gesture.pan.y * (strip.matches(":dir(rtl)") ? -1 : 1);
        return;
      }
      event.preventDefault();
      const { view: from, natural: size, stage: box, fit: floor } = live.current;
      if (!size) return;
      stopGlide();
      setSmooth(false);
      if ("zoom" in gesture) zoomFrom(from, zoomAbout(from, from.scale * gesture.zoom, fromStageCentre(event.clientX, event.clientY), size, box, floor));
      else if (pannable(from, size, box)) setChosen(clampView({ scale: from.scale, centreOffset: { x: from.centreOffset.x + gesture.pan.x, y: from.centreOffset.y + gesture.pan.y } }, size, box));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const close = (event: Event) => {
      if (!(event.target instanceof Node && menuRef.current?.contains(event.target))) setMenu(null);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [menu]);

  const startGlide = (velocity: Point) => {
    let speed = velocity;
    let last = performance.now();
    const frame = (now: number) => {
      const { view: from, natural: size, stage: box } = live.current;
      const dt = Math.min(32, now - last);
      last = now;
      speed = { x: speed.x * 0.95 ** (dt / 16), y: speed.y * 0.95 ** (dt / 16) };
      if (!size || Math.hypot(speed.x, speed.y) < 0.02) {
        glide.current = null;
        return;
      }
      setChosen(clampView({ scale: from.scale, centreOffset: { x: from.centreOffset.x + speed.x * dt, y: from.centreOffset.y + speed.y * dt } }, size, box));
      glide.current = requestAnimationFrame(frame);
    };
    glide.current = requestAnimationFrame(frame);
  };

  const retry = () => {
    setFailedSource(null);
    setSizes((known) => {
      const next = { ...known };
      delete next[current.src];
      return next;
    });
    setAttempt((value) => value + 1);
  };
  const closeFromBackdrop = (event: React.MouseEvent) => {
    if (event.target !== event.currentTarget) return;
    if (menu) setMenu(null);
    else if (!marks?.drawing) onClose();
  };
  const openMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    wake();
    setMenu({ left: Math.max(8, Math.min(event.clientX, window.innerWidth - 208)), top: Math.max(8, Math.min(event.clientY, window.innerHeight - 96)) });
  };
  const zooming = smooth && !reduced ? "200ms cubic-bezier(0.23, 1, 0.32, 1)" : null;
  const placed: React.CSSProperties | undefined = natural && {
    width: natural.w,
    height: natural.h,
    transform: `translate(-50%, -50%) translate(${view.centreOffset.x}px, ${view.centreOffset.y}px) scale(${view.scale})`,
    borderRadius: Math.min(PICTURE_CORNER / view.scale, Math.min(natural.w, natural.h) / 8),
    transition: zooming ? `transform ${zooming}, border-radius ${zooming}` : "none",
  };
  const percent = `${Math.round(view.scale * 100)}%`;
  const controlsHidden = resting && !menu && !feedback;

  return createPortal(
    <ScrimMotion
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("attach.previewAria", { name: current.name })}
      tabIndex={-1}
      data-media-viewer
      data-raw-dialog=""
      className={cn("fixed inset-0 bg-app outline-none", marks?.keyDialogOpen ? "z-[59]" : "z-[70]")}
      onMouseDown={closeFromBackdrop}
      onPointerMove={wake}
    >
      <SheetMotion
        ref={stageRef}
        className="absolute inset-x-0 top-[var(--safe-area-inset-top,env(safe-area-inset-top,0px))] isolate overflow-hidden"
        style={aboveFoot(strip ? STRIP_BAND : 0)}
        onMouseDown={closeFromBackdrop}
      >
        {!loaded && !failed && (
          <span className="absolute inset-0 flex items-center justify-center text-ink-secondary" role="status" aria-label={t("attach.loadingImage")}>
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          </span>
        )}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-ink-secondary" role="alert">
            <ImageOff size={28} />
            <span className="text-[13px]">{t("attach.imageUnavailable")}</span>
            <button type="button" onClick={retry} className="flex h-7 items-center gap-1.5 rounded-full border border-transparent bg-ink/[0.06] px-3 text-[12px] text-ink hover:bg-ink/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
              <RotateCcw size={13} /> {t("chat.retry")}
            </button>
          </div>
        ) : (
          <img
            key={`${current.src}:${attempt}`}
            ref={pictureRef}
            src={current.src}
            alt={current.name}
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth: w, naturalHeight: h } = event.currentTarget;
              const size = w > 0 && h > 0 ? { w, h } : { w: Math.max(1, stage.w - FIT_MARGIN * 2), h: Math.max(1, stage.h - FIT_MARGIN * 2) };
              setSizes((known) => ({ ...known, [current.src]: size }));
            }}
            onError={() => setFailedSource(current.src)}
            onDoubleClick={(event) => toggleActual(fromStageCentre(event.clientX, event.clientY))}
            onContextMenu={openMenu}
            onPointerDown={(event) => {
              if (strip && !canPan && event.pointerType !== "mouse") {
                startSwipe(event);
                return;
              }
              if (!canPan || event.button !== 0) return;
              stopGlide();
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, centreOffset: view.centreOffset, samples: [{ at: event.timeStamp, x: event.clientX, y: event.clientY }] };
              setSmooth(false);
            }}
            onPointerMove={(event) => {
              if (swipe.current) {
                moveSwipe(event);
                return;
              }
              const start = drag.current;
              if (!start || start.id !== event.pointerId || !natural) return;
              start.samples = [...start.samples.filter((sample) => event.timeStamp - sample.at < 100), { at: event.timeStamp, x: event.clientX, y: event.clientY }];
              setChosen(clampView({ scale: view.scale, centreOffset: { x: start.centreOffset.x + event.clientX - start.x, y: start.centreOffset.y + event.clientY - start.y } }, natural, stage));
            }}
            onPointerUp={(event) => {
              if (swipe.current) {
                endSwipe(event);
                return;
              }
              const start = drag.current;
              if (!start || start.id !== event.pointerId) return;
              drag.current = null;
              const first = start.samples[0]!;
              const elapsed = event.timeStamp - first.at;
              const velocity = elapsed > 0 ? { x: (event.clientX - first.x) / elapsed, y: (event.clientY - first.y) / elapsed } : { x: 0, y: 0 };
              if (!reduced && Math.hypot(velocity.x, velocity.y) >= 0.1) startGlide(velocity);
            }}
            onPointerCancel={(event) => { drag.current = null; cancelSwipe(event.currentTarget); }}
            onLostPointerCapture={(event) => { drag.current = null; cancelSwipe(event.currentTarget); }}
            style={placed ? {
              ...placed,
              boxShadow: `0 0 0 ${0.5 / view.scale}px color-mix(in srgb, var(--color-ink) 12%, transparent)`,
              touchAction: strip && !canPan ? "pan-y pinch-zoom" : undefined,
              imageRendering: view.scale > 1 ? "pixelated" : undefined,
            } : { transform: "translate(-50%, -50%)" }}
            className={cn(
              "absolute left-1/2 top-1/2 block max-w-none select-none",
              canPan ? "cursor-grab active:cursor-grabbing" : view.scale < 1 ? "cursor-zoom-in" : "cursor-default",
              loaded ? "opacity-100" : "opacity-0",
            )}
          />
        )}
        {marks && natural && placed && !failed && (
          <PictureMarkLayer marks={marks} placement={{ natural, stage, view, fit: fitted.scale, picture: placed, zooming, reduced }} onContextMenu={openMenu} />
        )}
      </SheetMotion>
      <span dir="auto" title={current.name}
        className="absolute left-1/2 top-[calc(var(--safe-area-inset-top,env(safe-area-inset-top,0px))+10px)] z-[1] h-10 max-w-[min(40%,calc(100%-480px-2*var(--caption-room,0px)))] -translate-x-1/2 truncate rounded-full bg-composer px-3.5 py-2.5 text-[14px] font-medium leading-5 text-ink inset-ring-[0.5px] inset-ring-ink/[0.08] [unicode-bidi:isolate] max-sm:hidden">
        {current.name}
      </span>
      <div role="toolbar" aria-label={t("attach.image")} className="absolute end-[var(--caption-room,0.75rem)] top-[calc(var(--safe-area-inset-top,env(safe-area-inset-top,0px))+12px)] z-[2] flex gap-2">
        {marks && <PictureMarkActions marks={marks} ready={loaded && !failed} />}
        {current.downloadUrl && (
          <a
            href={current.downloadUrl}
            download={current.downloadName ?? canonicalDownloadFilename({ fallback: current.name, source: current.downloadUrl })}
            className={VIEWER_ROUND}
            aria-label={t("attach.downloadAria", { name: current.name })}
            title={t("attach.download")}
          >
            <Download size={16} strokeWidth={1.75} />
          </a>
        )}
        <button type="button" onClick={onClose} className={VIEWER_ROUND} aria-label={t("attach.close")} title={t("attach.close")}>
          <Icon name="close" size={16} />
        </button>
      </div>
      {marks && <div style={aboveFoot((strip ? STRIP_BAND : 0) + 64)} className="absolute left-1/2 z-[2] w-[min(480px,calc(100%-32px))] -translate-x-1/2">{marks.warning}</div>}
      {feedback?.failed && (
        <span aria-hidden="true" style={aboveFoot((strip ? STRIP_BAND : 0) + 64)} className="glass-surface absolute left-1/2 z-[1] -translate-x-1/2 rounded-full px-3.5 py-1.5 text-[13px] leading-5 text-ink">
          {t(feedback.key)}
        </span>
      )}
      <div
        data-viewer-controls=""
        role="toolbar"
        aria-label={t("attach.imagePreview")}
        style={aboveFoot((strip ? STRIP_BAND : 0) + 12)}
        className={cn(
          "glass-surface absolute left-1/2 z-[1] flex h-11 max-w-[calc(100vw-24px)] -translate-x-1/2 items-center rounded-full px-1.5 text-ink transition-opacity duration-200 ease-out motion-reduce:transition-none",
          controlsHidden ? "opacity-0 hover:opacity-100 focus-within:opacity-100" : "opacity-100",
        )}
      >
        {strip && (
          <>
            <button type="button" onClick={() => go(index - 1)} disabled={index === 0} className={TOOLBAR_BUTTON} aria-label={t("attach.previous")} title={t("attach.previous")}>
              <ChevronLeft size={16} strokeWidth={1.75} className="rtl:-scale-x-100" />
            </button>
            <span className="min-w-12 shrink-0 text-center text-[13px] leading-5 tabular-nums text-ink-secondary">{inMessage.count > 1 && t("attach.position", inMessage)}</span>
            <button type="button" onClick={() => go(index + 1)} disabled={index === items.length - 1} className={TOOLBAR_BUTTON} aria-label={t("attach.next")} title={t("attach.next")}>
              <ChevronRight size={16} strokeWidth={1.75} className="rtl:-scale-x-100" />
            </button>
            <ToolbarDivider />
          </>
        )}
        <button type="button" onClick={() => zoomTo(zoomStep(view.scale, -1), undefined, true)} disabled={!loaded} className={cn(TOOLBAR_BUTTON, roomy)} aria-label={t("attach.zoomOut")} title={t("attach.zoomOut")}>
          <Minus size={16} strokeWidth={1.75} />
        </button>
        <button type="button" onClick={() => toggleActual()} disabled={!loaded} aria-label={t("attach.zoomToggle")} title={t("attach.zoomToggle")}
          className="h-8 min-w-14 shrink-0 rounded-full px-1.5 text-[13px] leading-5 tabular-nums text-ink transition-colors duration-[120ms] ease-out hover:bg-ink/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-35">
          {percent}
        </button>
        <button type="button" onClick={() => zoomTo(zoomStep(view.scale, 1), undefined, true)} disabled={!loaded} className={cn(TOOLBAR_BUTTON, roomy)} aria-label={t("attach.zoomIn")} title={t("attach.zoomIn")}>
          <Plus size={16} strokeWidth={1.75} />
        </button>
        <ToolbarDivider />
        <button type="button" onClick={() => void copy()} disabled={!loaded} className={TOOLBAR_BUTTON} aria-label={t("attach.copyImage")} title={t("attach.copyImage")}>
          {feedback?.key === "attach.imageCopied" ? <Check size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />}
        </button>
        {current.openUrl && (
          <a href={current.openUrl} target="_blank" rel="noreferrer" className={TOOLBAR_BUTTON}
            aria-label={t("attach.openOriginalAria", { name: current.name })} title={t("attach.openOriginal")}>
            <ExternalLink size={16} strokeWidth={1.75} />
          </a>
        )}
        <span role="status" className="sr-only">{feedback ? t(feedback.key) : ""}</span>
      </div>
      {strip && (
        <div style={aboveFoot(16)} className="absolute inset-x-0 flex justify-center text-ink">
          <div className="max-w-[90vw]"><ViewerStrip images={items} index={index} onPick={pick} /></div>
        </div>
      )}
      {menu && (
        <div ref={menuRef} role="group" aria-label={current.name} style={menu} className={cn("fixed z-[2] w-[200px]", MENU_SHEET)}>
          <button type="button" onClick={() => void copy()} className={MENU_ROW}>
            <Copy size={16} />{t("attach.copyImage")}
          </button>
          {current.path && (
            <button type="button" onClick={() => void copyPath(current.path!)} className={MENU_ROW}>
              <Link size={16} />{t("attach.copyPath")}
            </button>
          )}
        </div>
      )}
    </ScrimMotion>,
    document.body,
  );
}
