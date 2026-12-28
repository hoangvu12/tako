import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, ImageOff, Link, RotateCcw } from "@/icons";
import { cn } from "@/lib/cn";
import { COPY_FEEDBACK_MS, copyText } from "@/lib/copy-text";
import { canonicalDownloadFilename } from "@/lib/download-filename";
import { t } from "@/lib/i18n";
import { placeInMessage } from "@/lib/place-in-message";
import { phoneBridge } from "@/lib/phone-bridge";
import { imeComposing } from "@/lib/ime-composing";
import { IconButton, IconLink } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { Spinner } from "@/components/atoms/Spinner";
import { Icon } from "@/components/atoms/icons/Icon";
import { createMenuController, menuGroups, MenuRows, SharedMenu } from "@/components/molecules/Menu";
import type { ViewerImage } from "@/components/organisms/attachments/MessageImages";
import { useMotionReduced } from "@/components/molecules/SheetMotion";
import { Window, WindowTitle } from "@/components/molecules/Window";
import { copyPicture } from "./copy-picture";
import { zoomStep } from "./image-zoom";
import { PictureMarkActions } from "./PictureMarkActions";
import { PictureMarkLayer } from "./PictureMarkLayer";
import { usePictureMarks } from "./PictureMarking";
import { usePictureSwipe } from "./use-picture-swipe";
import { usePictureView } from "./use-picture-view";
import { previewKeyAction } from "./viewer-keys";
import { ViewerStrip } from "./ViewerStrip";
import { ViewerToolbar } from "./ViewerToolbar";

const isInItsPopups = (target: EventTarget | null) => target instanceof Element && target.closest("[role=menu], [data-picture-edits]") !== null;
const CONTROLS_REST_MS = 1600;
const FAILURE_SHOWN_MS = 5_000;
const PICTURE_CORNER = 8;
const STRIP_BAND = 80;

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
  if (phone) return null;
  return (
    <Window size="screen" entrance={false} data-media-viewer="" onClose={props.onClose}>
      <PictureViewer items={items} initialIndex={initialIndex} onShow={onShow} onClose={props.onClose} />
    </Window>
  );
}

type FeedbackKey = "attach.markUp.failed" | "attach.imageCopied" | "attach.copyImageFailed" | "attach.pathCopied" | "attach.copyPathFailed";
interface Feedback { key: FeedbackKey; failed: boolean }

type ViewerProps = Pick<PreviewDialogProps, "onShow" | "onClose"> & { items: ViewerImage[]; initialIndex: number };

function PictureViewer({ items, initialIndex, onShow, onClose }: ViewerProps) {
  const [picked, setPicked] = useState(items[initialIndex]!);
  const index = Math.max(0, items.indexOf(picked));
  const current = items[index]!;
  useEffect(() => { if (current.id) onShow?.(current.id); }, [current.id, onShow]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const pictureRef = useRef<HTMLImageElement>(null);
  const reduced = useMotionReduced();
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [resting, setResting] = useState(false);
  const [pictureMenu] = useState(() => createMenuController<ViewerImage>());
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const restTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copyRun = useRef(0);

  const strip = items.length > 1;
  const picture = usePictureView({ src: current.src, around: dialogRef, strip, reduced });
  const { stageRef, stage, natural, view, canPan } = picture;
  const loaded = Boolean(natural);
  const failed = failedSource === current.src;
  const inMessage = placeInMessage(items, index);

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
    };
  }, [wake]);

  const go = (next: number) => {
    if (next === index || marks?.stroke) return;
    picture.dropDrag();
    copyRun.current += 1;
    clearTimeout(feedbackTimer.current);
    setFeedback(null);
    setPicked(items[next]!);
    setFailedSource(null);
    picture.fit();
  };
  const latestGo = useRef(go);
  latestGo.current = go;
  const pick = useCallback((next: number) => latestGo.current(next), []);

  const swipe = usePictureSwipe({ index, count: items.length, stageWidth: stage.w, reduced, go });

  const say = (key: FeedbackKey, failed: boolean) => {
    setFeedback({ key, failed });
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback(null), failed ? FAILURE_SHOWN_MS : COPY_FEEDBACK_MS);
  };
  const report = async (copying: Promise<boolean>, done: FeedbackKey, refused: FeedbackKey) => {
    const run = ++copyRun.current;
    const ok = await copying;
    if (run === copyRun.current) say(ok ? done : refused, !ok);
  };
  const copy = () => report(copyPicture(current.src), "attach.imageCopied", "attach.copyImageFailed");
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
    if (behindKeyDialog.current || isInItsPopups(event.target)) return;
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
      else if (action === "zoomIn") picture.zoomTo(zoomStep(view.scale, 1));
      else if (action === "zoomOut") picture.zoomTo(zoomStep(view.scale, -1));
      else if (action === "fit") picture.fit();
      else if (action === "actual") picture.zoomTo(1);
      else void copy();
      return;
    }
    if (event.key !== "Tab") event.stopPropagation();
  };

  useEffect(() => {
    const key = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  const retry = () => {
    setFailedSource(null);
    picture.forgetSize();
    setAttempt((value) => value + 1);
  };
  const dropGesture = (event: React.PointerEvent<HTMLImageElement>) => {
    picture.dropDrag();
    swipe.cancel(event.currentTarget);
  };
  const closeFromBackdrop = (event: React.MouseEvent) => {
    if (event.target === event.currentTarget && !marks?.drawing) onClose();
  };
  const openMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    wake();
    setMenuOpen(true);
    void pictureMenu.open({ payload: current, anchor: { x: event.clientX, y: event.clientY } }).then(() => {
      setMenuOpen(false);
      dialogRef.current?.focus();
    });
  };
  const zooming = picture.isSmooth ? "200ms cubic-bezier(0.23, 1, 0.32, 1)" : null;
  const placed: React.CSSProperties | undefined = natural && {
    width: natural.w,
    height: natural.h,
    transform: `translate(-50%, -50%) translate(${view.centreOffset.x}px, ${view.centreOffset.y}px) scale(${view.scale})`,
    borderRadius: Math.min(PICTURE_CORNER / view.scale, Math.min(natural.w, natural.h) / 8),
    transition: zooming ? `transform ${zooming}, border-radius ${zooming}` : "none",
  };

  return (
    <div
      ref={dialogRef}
      data-autofocus=""
      tabIndex={-1}
      className="absolute inset-0 outline-none"
      onMouseDown={closeFromBackdrop}
      onPointerMove={wake}
    >
      <WindowTitle className="sr-only">{t("attach.previewAria", { name: current.name })}</WindowTitle>
      <div
        ref={stageRef}
        className="absolute inset-x-0 top-[var(--safe-area-inset-top,env(safe-area-inset-top,0px))] isolate overflow-hidden"
        style={aboveFoot(strip ? STRIP_BAND : 0)}
        onMouseDown={closeFromBackdrop}
      >
        {!loaded && !failed && (
          <span className="absolute inset-0 flex items-center justify-center text-ink-secondary" role="status" aria-label={t("attach.loadingImage")}>
            <Spinner size="icon" />
          </span>
        )}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-ink-secondary" role="alert">
            <ImageOff size={28} />
            <span className="text-label">{t("attach.imageUnavailable")}</span>
            <Button size="row" icon={<RotateCcw />} onClick={retry}>{t("common.tryAgain")}</Button>
          </div>
        ) : (
          <img
            key={`${current.src}:${attempt}`}
            ref={pictureRef}
            src={current.src}
            alt={current.name}
            draggable={false}
            onLoad={(event) => picture.noteSize(event.currentTarget)}
            onError={() => setFailedSource(current.src)}
            onDoubleClick={(event) => picture.toggleActual(picture.fromStageCentre(event.clientX, event.clientY))}
            onContextMenu={openMenu}
            onPointerDown={(event) => (strip && !canPan && event.pointerType !== "mouse" ? swipe.start(event) : picture.startDrag(event))}
            onPointerMove={(event) => (swipe.isSwiping() ? swipe.move(event) : picture.moveDrag(event))}
            onPointerUp={(event) => (swipe.isSwiping() ? swipe.end(event) : picture.endDrag(event))}
            onPointerCancel={dropGesture}
            onLostPointerCapture={dropGesture}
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
          <PictureMarkLayer marks={marks} placement={{ natural, stage, view, fit: picture.fitScale, picture: placed, zooming, reduced }} onContextMenu={openMenu} />
        )}
      </div>
      <span dir="auto" title={current.name}
        className="absolute left-1/2 top-[calc(var(--safe-area-inset-top,env(safe-area-inset-top,0px))+10px)] z-[1] h-10 max-w-[min(40%,calc(100%-480px-2*var(--caption-room,0px)))] -translate-x-1/2 truncate rounded-full bg-composer px-3.5 py-2.5 text-body font-medium text-ink inset-ring-[0.5px] inset-ring-ink/[0.08] [unicode-bidi:isolate] max-sm:hidden">
        {current.name}
      </span>
      <div role="toolbar" aria-label={t("attach.image")} className="absolute end-[var(--caption-room,0.75rem)] top-[calc(var(--safe-area-inset-top,env(safe-area-inset-top,0px))+12px)] z-[2] flex gap-2">
        {marks && <PictureMarkActions marks={marks} ready={loaded && !failed} />}
        {current.downloadUrl && (
          <IconLink
            look="floating"
            size="card"
            href={current.downloadUrl}
            download={current.downloadName ?? canonicalDownloadFilename({ fallback: current.name, source: current.downloadUrl })}
            label={t("attach.downloadAria", { name: current.name })}
            title={t("attach.download")}
          >
            <Download size={16} strokeWidth={1.75} />
          </IconLink>
        )}
        <IconButton look="floating" size="card" onClick={onClose} label={t("attach.close")}>
          <Icon name="close" size={16} />
        </IconButton>
      </div>
      {marks && <div style={aboveFoot((strip ? STRIP_BAND : 0) + 64)} className="absolute left-1/2 z-[2] w-[min(480px,calc(100%-32px))] -translate-x-1/2">{marks.warning}</div>}
      {feedback?.failed && (
        <span aria-hidden="true" style={aboveFoot((strip ? STRIP_BAND : 0) + 64)} className="glass-surface absolute left-1/2 z-[1] -translate-x-1/2 rounded-full px-3.5 py-1.5 text-label leading-5 text-ink">
          {t(feedback.key)}
        </span>
      )}
      <ViewerToolbar
        image={current}
        index={index}
        count={items.length}
        inMessage={inMessage}
        picture={picture}
        copied={feedback?.key === "attach.imageCopied"}
        said={feedback ? t(feedback.key) : ""}
        isHidden={resting && !menuOpen && !feedback}
        style={aboveFoot((strip ? STRIP_BAND : 0) + 12)}
        onGo={go}
        onCopy={() => void copy()}
      />
      {strip && (
        <div style={aboveFoot(16)} className="absolute inset-x-0 flex justify-center text-ink">
          <div className="max-w-[90vw]"><ViewerStrip images={items} index={index} onPick={pick} /></div>
        </div>
      )}
      <SharedMenu controller={pictureMenu} label={({ name }) => name}>
        {({ path }) => <MenuRows rows={menuGroups([[
          { key: "copy-image", label: t("attach.copyImage"), icon: <Copy size={16} />, onSelect: () => void copy() },
          path ? { key: "copy-path", label: t("attach.copyPath"), icon: <Link size={16} />, onSelect: () => void copyPath(path) } : null,
        ]])} />}
      </SharedMenu>
    </div>
  );
}
