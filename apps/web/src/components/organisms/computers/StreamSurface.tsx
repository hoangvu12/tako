// Adapted from pingdotgg/t3code@00cdceb1 apps/web/src/browser/ServerBrowserSurface.tsx, MIT License, Copyright (c)
// 2026 T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified.
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

import {
  createPreviewFramePainter,
  type PreviewStreamControl,
  type PreviewStreamEvents,
  type PreviewStreamInput,
  type PreviewStreamViewport,
} from "@/lib/browser-stream-client";
import type { LiveStreamClient } from "@/lib/browser-stream-v1";
import { copyText } from "@/lib/copy-text";
import { Spinner } from "@/components/atoms/Spinner";
import { PageKeys, type PageKeysHandle } from "./PageKeys";
import { PageNotices, usePageNotices } from "./PageNotices";
import { operable } from "./page-points";
import { PageQuestion } from "./PageQuestion";
import { usePagePointer } from "./use-page-pointer";

export interface StreamSurfaceHandle {
  readonly canvas: () => HTMLCanvasElement | null;
  readonly viewport: () => PreviewStreamViewport | null;
  readonly focusPage: () => void;
  readonly showNotice: (message: string) => void;
}

export type SurfaceConnect = (size: { width: number; height: number }, events: PreviewStreamEvents) => LiveStreamClient;

const RESIZE_THROTTLE_MS = 150;

export function StreamSurface(props: {
  readonly connect: SurfaceConnect;
  readonly input: (input: PreviewStreamInput) => void;
  readonly label?: string;
  readonly onClient?: (client: LiveStreamClient | null) => void;
  readonly onControl?: (control: PreviewStreamControl | null) => void;
  readonly onMessage?: (message: Readonly<Record<string, unknown>>) => void;
  readonly quietNotice?: (message: string) => boolean;
  readonly onConnectedChange?: (connected: boolean) => void;
  readonly onFirstFrame?: () => void;
  readonly onViewport?: (viewport: PreviewStreamViewport) => void;
  readonly onGone?: (refusal?: string) => void;
  readonly fixedViewport?: { readonly width: number; readonly height: number };
  readonly onClipboard?: (text: string) => void;
  readonly suppressConnectingSpinner?: boolean;
  readonly className?: string;
  readonly ref?: Ref<StreamSurfaceHandle>;
}) {
  const { connect, ref } = props;
  const propsRef = useRef(props);
  propsRef.current = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<PageKeysHandle | null>(null);
  const clientRef = useRef<LiveStreamClient | null>(null);
  const viewportRef = useRef<PreviewStreamViewport | null>(null);
  const sizeRef = useRef<{ width: number; height: number } | null>(null);
  const hasFrameRef = useRef(false);
  const controlRef = useRef<PreviewStreamControl | null>(null);
  const [control, setControl] = useState<PreviewStreamControl | null>(null);
  const [connected, setConnected] = useState(false);
  const [painted, setPainted] = useState(false);
  const { notices, notify, dismiss } = usePageNotices();
  const [sized, setSized] = useState(false);

  const send = useCallback((message: PreviewStreamInput) => {
    propsRef.current.input(message);
  }, []);

  const focusPage = useCallback(() => keysRef.current?.focus(), []);
  const { onPointer, letGo: letGoOfPointer } = usePagePointer({ canvasRef, viewportRef, hasFrameRef, controlRef, send, onPress: focusPage });

  useImperativeHandle(ref, () => ({
    canvas: () => (hasFrameRef.current ? canvasRef.current : null),
    viewport: () => viewportRef.current,
    focusPage,
    showNotice: (message) => notify({ kind: "error", message }),
  }), [focusPage, notify]);

  useEffect(() => {
    const element = canvasRef.current?.parentElement;
    if (!element || typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const measure = () => {
      timer = null;
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const fixed = propsRef.current.fixedViewport;
      const size = fixed ? { width: fixed.width, height: fixed.height } : { width: Math.round(rect.width), height: Math.round(rect.height) };
      const previous = sizeRef.current;
      if (previous?.width === size.width && previous.height === size.height) return;
      sizeRef.current = size;
      if (previous === null) setSized(true);
      else clientRef.current?.send({ type: "resize", ...size });
    };
    const observer = new ResizeObserver(() => {
      if (timer !== null) return;
      timer = setTimeout(measure, sizeRef.current === null ? 0 : RESIZE_THROTTLE_MS);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const size = sizeRef.current;
    if (!sized || !canvas || !size) return;
    hasFrameRef.current = false;
    setPainted(false);
    const painter = createPreviewFramePainter(canvas, () => {
      if (hasFrameRef.current) return;
      hasFrameRef.current = true;
      setPainted(true);
      propsRef.current.onFirstFrame?.();
    });
    const setControlState = (next: PreviewStreamControl | null) => {
      const previous = controlRef.current;
      controlRef.current = next;
      setControl(next);
      propsRef.current.onControl?.(next);
      if (next?.controller === "you" && previous?.controller !== "you" && sizeRef.current) {
        clientRef.current?.send({ type: "resize", ...sizeRef.current });
      }
      if (!operable(next)) {
        letGoOfPointer();
        keysRef.current?.letGo();
      }
    };
    const client = connect(
      size,
      {
        onFrame: (frame) => painter.paint(frame),
        onClipboard: (text) => {
          if (propsRef.current.onClipboard) {
            propsRef.current.onClipboard(text);
            return;
          }
          void copyText(text).then((result) => { if (result === "failed") notify({ kind: "clipboard", text }); });
        },
        onViewport: (viewport) => {
          viewportRef.current = viewport;
          propsRef.current.onViewport?.(viewport);
        },
        onControl: setControlState,
        onMessage: (message) => {
          if (message.type === "notice" && typeof message.message === "string" && !propsRef.current.quietNotice?.(message.message)) {
            notify({ kind: "error", message: message.message });
          }
          propsRef.current.onMessage?.(message);
        },
        onConnectedChange: (next) => {
          setConnected(next);
          propsRef.current.onConnectedChange?.(next);
          if (next) return;
          hasFrameRef.current = false;
          setPainted(false);
          setControlState(null);
        },
        onGone: (refusal) => propsRef.current.onGone?.(refusal),
      },
    );
    clientRef.current = client;
    propsRef.current.onClient?.(client);
    return () => {
      painter.stop();
      client.stop();
      if (clientRef.current === client) clientRef.current = null;
      propsRef.current.onClient?.(null);
      setControlState(null);
      setConnected(false);
    };
  }, [connect, letGoOfPointer, notify, sized]);

  return (
    <div className={`relative flex min-h-0 flex-1 flex-col overflow-hidden ${props.className ?? ""}`} data-browser-surface>
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="block size-full touch-none object-contain"
          style={{ cursor: operable(control) ? "default" : "not-allowed" }}
          onPointerDown={onPointer}
          onPointerMove={onPointer}
          onPointerUp={onPointer}
          onPointerCancel={onPointer}
          onMouseDown={(event) => event.preventDefault()}
          onContextMenu={(event) => event.preventDefault()}
        />
        <PageKeys ref={keysRef} control={control} label={props.label} send={send} />
        {connected && !painted && !props.suppressConnectingSpinner ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-ink-secondary" aria-hidden="true"><Spinner size="page" /></div>
        ) : null}
        {control?.dialog && control.controller !== "another-viewer" ? (
          <PageQuestion key={`${control.dialog.message}\n${control.dialog.defaultValue ?? ""}`} question={control.dialog} isYours={control.controller === "you"} answer={(message) => clientRef.current?.send(message)} />
        ) : null}
        <PageNotices notices={notices} dismiss={dismiss} />
      </div>
    </div>
  );
}
