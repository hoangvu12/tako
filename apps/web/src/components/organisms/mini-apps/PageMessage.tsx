import { useEffect, useState } from "react";
import { Maximize2 } from "@/icons";
import { IconButton } from "@/components/atoms/IconButton";
import { Badge } from "@/components/atoms/Badge";
import { t } from "@/lib/i18n";
import { phoneBridge } from "@/lib/phone-bridge";
import type { Message } from "@/state/store";
import type { AppPayload } from "../../../../../../packages/shared/app";
import { PAGE_HEIGHT } from "../../../../../../packages/shared/app-frame/page-height";
import type { AppPool } from "./app-pool";
import { AppPlaceholder, AppStrip } from "./AppChrome";
import { AppFrame } from "./AppFrame";
import { PageFullScreen, usePageUpdated } from "./PageTools";
import { offerPageReload } from "./page-reloads";
import { useMountedApp } from "./use-mounted-app";

export const PAGE_HELD = "tako:page-held";

export function PageMessage({ botId, botName, threadId, message, payload, pool }: {
  botId: string;
  botName: string;
  threadId: string;
  message: Message;
  payload: AppPayload;
  pool?: AppPool;
}) {
  const { id } = message;
  const isUpdated = usePageUpdated(payload.rev ?? 0);
  const page = useMountedApp({ botId, threadId, messageId: id, payload, start: PAGE_HEIGHT.start, pool });
  const { current, state, height, reload } = page;
  const [isFullScreen, setFullScreen] = useState(false);
  useEffect(() => offerPageReload(id, reload), [id, reload]);
  const onHold = phoneBridge() ? () => page.row.current?.dispatchEvent(new CustomEvent(PAGE_HELD, { bubbles: true })) : undefined;

  return (
    <div
      ref={page.row}
      role="group"
      aria-label={t("app.aria.row", { title: payload.title })}
      data-app={id}
      data-app-state={state}
      data-app-source="html"
      data-app-rev={payload.rev ?? 0}
      className="w-full max-w-[560px] text-start"
    >
      {state === "unavailable" ? (
        message.text && <div dir="auto" className="line-clamp-6 whitespace-pre-wrap text-label text-ink-secondary">{message.text}</div>
      ) : (
        <div data-app-box className="group/page relative w-full overflow-hidden rounded-2xl" style={{ height }}>
          {current && !isFullScreen ? (
            <>
              <AppFrame key={current.key} doc={current.doc} botId={botId} threadId={threadId} title={payload.title} height={height} maxHeight={PAGE_HEIGHT.most} handle={page.frame}
                onHeight={page.onHeight} onProblem={page.onProblem} onTeardownRequested={page.onTeardownRequested} onHold={onHold} />
              {isUpdated && <span role="status" data-page-updated className="absolute start-2 top-2 flex"><Badge tone="accent">{t("chat.preview.updated")}</Badge></span>}
              <IconButton look="floating" size="row" label={t("chat.preview.fullScreen")} onClick={() => setFullScreen(true)}
                className="absolute end-2 top-2 opacity-0 transition-opacity duration-150 group-hover/page:opacity-100 group-focus-within/page:opacity-100 pointer-coarse:opacity-100">
                <Maximize2 size={14} />
              </IconButton>
            </>
          ) : (
            <AppPlaceholder height={height} loading={state === "loading"} label={state === "collapsed" ? t("app.openAgain") : undefined} open={state === "idle" || state === "collapsed" ? reload : undefined} />
          )}
        </div>
      )}
      {page.trouble && <AppStrip {...page.trouble} className="mt-1" />}
      {isFullScreen && current && (
        <PageFullScreen payload={payload} madeBy={t("app.origin.page", { bot: botName })} newest={current.doc} botId={botId} threadId={threadId} close={() => setFullScreen(false)} />
      )}
    </div>
  );
}
