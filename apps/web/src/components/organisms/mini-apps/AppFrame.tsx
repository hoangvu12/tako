import { useLayoutEffect, useRef, type MutableRefObject } from "react";
import { appVersion, openExternalLink } from "@/lib/app-links";
import { useStore } from "@/state/store";
import type { AppBlockedReason, AppDocument } from "../../../../../../packages/shared/app";
import { RPC_HOST_REFUSED, type JsonRpcError } from "../../../../../../packages/shared/app-frame/bridge";
import { randomUuid } from "@/lib/random-uuid";
import { callAppRpc, postAppContext, sendAppMessage } from "@/state/server-data/app-pages";
import { mountAppFrame } from "./app-frame-host";
import { appHostContext, appMaxHeight, appThemeContext } from "./app-host-context";

export interface AppFrameHandle {
  teardown(): Promise<void>;
  iframe?: HTMLIFrameElement;
  moveTo(place: HTMLElement | null): void;
}

export type AppFrameProblem =
  | { kind: "sign-in"; server: string }
  | { kind: "offline" }
  | { kind: "blocked"; reason: AppBlockedReason; text?: string };

export interface AppFrameProps {
  doc: AppDocument;
  botId: string;
  threadId: string;
  title: string;
  height: number;
  handle: MutableRefObject<AppFrameHandle | null>;
  onHeight(height: number): void;
  onProblem(problem: AppFrameProblem | null): void;
  onTeardownRequested(): void;
  onBackground?: (isOwn: boolean) => void;
  fill?: boolean;
  maxHeight?: number;
}

const refusal = (message: string): JsonRpcError => ({ code: RPC_HOST_REFUSED, message });

export function AppFrame(props: AppFrameProps) {
  const box = useRef<HTMLDivElement | null>(null);
  const { flushBotPatches } = useStore();
  const latest = useRef({ ...props, flushBotPatches });
  latest.current = { ...props, flushBotPatches };
  const { doc, botId, threadId, fill } = props;

  useLayoutEffect(() => {
    const container = box.current;
    if (!container) return;
    const messageId = doc.messageId;
    const cap = () => latest.current.maxHeight ?? appMaxHeight();
    let maxHeight = cap();
    const host = mountAppFrame({
      container,
      doc,
      title: latest.current.title,
      height: latest.current.height,
      hostContext: appHostContext({ width: container.clientWidth || 600, maxHeight }),
      hostVersion: appVersion(),
      ...(import.meta.env?.DEV ? { log: (params: unknown) => console.info("[app]", params) } : {}),
      ...(fill ? { fill: true } : {}),
      adapter: {
        async callRpc(method, params) {
          const outcome = await callAppRpc({ botId, threadId, messageId, method, params });
          if (outcome.ok) return outcome.result;
          if (outcome.signIn) {
            latest.current.onProblem({ kind: "sign-in", server: outcome.signIn.server });
            throw refusal("Sign-in needed");
          }
          if (outcome.blocked) latest.current.onProblem({ kind: "blocked", ...outcome.blocked });
          else if (outcome.status === 0) latest.current.onProblem({ kind: "offline" });
          throw outcome.error;
        },
        async sendMessage(text) {
          await latest.current.flushBotPatches(botId);
          await sendAppMessage({ botId, threadId, messageId, text, sendId: randomUuid() });
        },
        openLink: (url) => openExternalLink(url),
        setContext: (update) => postAppContext({ botId, threadId, messageId, update }),
        resize: (height) => latest.current.onHeight(height),
        teardownRequested: () => latest.current.onTeardownRequested(),
        background: (isOwn) => latest.current.onBackground?.(isOwn),
      },
    });
    const own: AppFrameHandle = { teardown: () => host.teardown(), iframe: host.iframe, moveTo: (place) => host.moveTo(place) };
    latest.current.handle.current = own;

    const skin = new MutationObserver(() => host.contextChanged(appThemeContext()));
    skin.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] });
    let width = Math.round(container.clientWidth);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      timer = undefined;
      const nextWidth = Math.round(container.clientWidth);
      const nextMax = cap();
      if (nextWidth <= 0 || (nextWidth === width && nextMax === maxHeight)) return;
      width = nextWidth;
      maxHeight = nextMax;
      host.contextChanged({ containerDimensions: { width, maxHeight } });
    };
    const later = () => { if (timer === undefined) timer = setTimeout(measure, 150); };
    const sized = new ResizeObserver(later);
    sized.observe(container);
    window.addEventListener("resize", later);

    return () => {
      skin.disconnect();
      sized.disconnect();
      window.removeEventListener("resize", later);
      if (timer !== undefined) clearTimeout(timer);
      if (latest.current.handle.current === own) latest.current.handle.current = null;
      host.retire();
    };
  }, [doc, botId, threadId, fill]);

  return <div ref={box} data-app-frame-box className={fill ? "h-full w-full" : "w-full"} />;
}
