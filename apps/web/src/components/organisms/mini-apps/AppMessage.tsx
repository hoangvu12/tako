import { useId, useState } from "react";
import type { Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { AppPayload } from "../../../../../../packages/shared/app";
import { APP_FRAME_LIMITS } from "../../../../../../packages/shared/app-frame/bridge";
import type { AppPool } from "./app-pool";
import { AppHeader, AppInfo, AppOpenButton, AppPlaceholder, AppStrip, APP_SURFACE } from "./AppChrome";
import { AppFrame } from "./AppFrame";
import { PageMessage, type PageMaker } from "./PageMessage";
import { useMountedApp } from "./use-mounted-app";

interface AppMessageProps {
  botId: string;
  threadId?: string;
  message: Message;
  pool?: AppPool;
}

export function AppMessage({ botId, maker, threadId, message, pool, onForward }: AppMessageProps & { maker: PageMaker; onForward?: () => void }) {
  const payload = message.app;
  if (!payload || !threadId) {
    return message.text
      ? <div className="chat-text w-fit max-w-[min(42rem,78%)] rounded-2xl bg-card px-4 py-2.5 text-lead leading-relaxed whitespace-pre-wrap text-ink">{message.text}</div>
      : null;
  }
  return payload.source === "html"
    ? <PageMessage botId={botId} maker={maker} threadId={threadId} message={message} payload={payload} pool={pool} onForward={onForward} />
    : <ServerAppMessage botId={botId} threadId={threadId} message={message} payload={payload} pool={pool} />;
}

function ServerAppMessage({ botId, threadId, message, payload, pool }: AppMessageProps & { threadId: string; payload: AppPayload }) {
  const infoId = `${useId()}-info`;
  const [infoOpen, setInfoOpen] = useState(false);
  const app = useMountedApp({ botId, threadId, messageId: message.id, payload, start: APP_FRAME_LIMITS.defaultHeight, pool });
  const { current, state, height, reload } = app;
  const bordered = payload.border !== false;

  return (
    <div
      ref={app.row}
      role="group"
      aria-label={t("app.aria.row", { title: payload.title })}
      data-app={message.id}
      data-app-state={state}
      data-app-source={payload.source}
      className="w-full max-w-[560px] text-start"
    >
      <div className={cn(bordered ? APP_SURFACE : "w-full")}>
        <AppHeader
          title={payload.title}
          origin={t("app.origin.mcp", { server: payload.mcp?.serverTitle || payload.mcp?.server || payload.title })}
          infoId={infoId}
          infoOpen={infoOpen}
          onInfo={() => setInfoOpen((open) => !open)}
          onReload={payload.doc ? reload : undefined}
          reloading={app.isReloading && Boolean(current)}
          bordered={bordered}
        />
        {infoOpen && <AppInfo id={infoId} network={payload.network} bytes={payload.bytes} className={cn("border-t border-transparent", bordered ? "mx-4" : "mb-2")} />}
        {state === "collapsed" ? (
          <div className={cn("flex", bordered ? "px-4 pb-3.5" : "pb-2")}>
            <AppOpenButton label={t("app.openAgain")} onClick={reload} />
          </div>
        ) : state === "unavailable" ? (
          message.text && <div dir="auto" className={cn("line-clamp-6 whitespace-pre-wrap text-label text-ink-secondary", bordered ? "px-4 pb-3" : "pb-2")}>{message.text}</div>
        ) : (
          <div data-app-box className={cn("relative w-full", bordered && "border-t border-transparent")} style={{ height }}>
            {current
              ? <AppFrame key={current.key} doc={current.doc} botId={botId} threadId={threadId} title={payload.title} height={height} handle={app.frame}
                  onHeight={app.onHeight} onProblem={app.onProblem} onTeardownRequested={app.onTeardownRequested} />
              : <AppPlaceholder height={height} loading={state === "loading"} open={state === "loading" ? undefined : reload} />}
          </div>
        )}
        {app.trouble && <AppStrip {...app.trouble} className={bordered ? "mx-4" : "mt-2"} />}
      </div>
    </div>
  );
}
