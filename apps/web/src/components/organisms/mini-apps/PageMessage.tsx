import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Maximize2 } from "@/icons";
import { Badge } from "@/components/atoms/Badge";
import { IconButton } from "@/components/atoms/IconButton";
import { plainBotBubble } from "@/components/organisms/chat/chat-bubble";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Message } from "@/state/store";
import type { AppPayload } from "../../../../../../packages/shared/app";
import { PAGE_HEIGHT } from "../../../../../../packages/shared/app-frame/page-height";
import type { AppPool } from "./app-pool";
import { AppFrame, type AppFrameHandle } from "./AppFrame";
import { PageFullScreen, type PageMaker } from "./PageFullScreen";
import { PageLine } from "./PageLine";
import { offerPageReload } from "./page-reloads";
import { useMountedApp } from "./use-mounted-app";
import { useKeyboardInside, useUpdatedOnScreen } from "./use-page-corner";

export type { PageMaker };

const FADE = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.15 } } as const;

const wordsWithoutTitle = (text: string) => text.replace(/^\[App\][^\n]*\n?/, "").trim();

export function PageMessage({ botId, maker, threadId, message, payload, pool, onForward }: {
  botId: string;
  maker: PageMaker;
  threadId: string;
  message: Message;
  payload: AppPayload;
  pool?: AppPool;
  onForward?: () => void;
}) {
  const { id } = message;
  const { title } = payload;
  const page = useMountedApp({ botId, threadId, messageId: id, payload, start: undefined, keepsOldUntilDrawn: true, pool });
  const { row, current, state, height, reload } = page;
  const [lastDrawn, setDrawn] = useState<(NonNullable<typeof current> & { frame: AppFrameHandle }) | null>(null);
  const drawn = current && lastDrawn;
  const [backgrounds, setBackgrounds] = useState<Readonly<Record<number, boolean>>>({});
  const hasOwnBackground = Boolean(drawn && backgrounds[drawn.key]);
  const [isFullScreen, setFullScreen] = useState(false);
  const corner = useRef<HTMLDivElement>(null);
  const isUpdated = useUpdatedOnScreen(drawn?.doc.rev, corner);
  const isKeyboardInside = useKeyboardInside(row);
  useEffect(() => offerPageReload(id, reload), [id, reload]);
  useEffect(() => {
    if (current) return;
    setDrawn(null);
    setFullScreen(false);
  }, [current]);

  const isOnlyALine = !drawn && Boolean(page.failure || ((state === "idle" || state === "collapsed") && !page.opensByItself));
  const words = wordsWithoutTitle(message.text ?? "");
  const frames = [...(drawn && drawn.key !== current?.key ? [drawn] : []), ...(current ? [current] : [])];
  return (
    <div
      ref={row}
      role="group"
      aria-label={t("app.aria.row", { title })}
      data-app={id}
      data-app-state={state}
      data-app-source="html"
      data-app-rev={payload.rev}
      className="w-full max-w-[560px] text-start"
    >
      {state === "unavailable" ? (
        <>
          <PageLine title={title} state="unavailable" />
          {words && <div dir="auto" data-chat-bubble="simple" className={cn(plainBotBubble(), "mt-1 max-w-full pointer-coarse:max-w-full")}>{words}</div>}
        </>
      ) : (
        <div data-app-box className={cn("group/page relative w-full", (!drawn || hasOwnBackground) && "overflow-hidden", hasOwnBackground && "rounded-card")} style={{ height: isOnlyALine ? undefined : height }}>
          {!drawn && <PageLine title={title} state={page.failure ? "offline" : state === "live" || state === "loading" ? "loading" : "closed"} onOpen={reload} />}
          {drawn && (
            <div className="absolute end-2 top-2 z-[1] flex items-center gap-1.5">
              <AnimatePresence>
                {isUpdated && <motion.span key="updated" {...FADE} role="status" data-page-updated className="flex rounded-square bg-composer"><Badge tone="accent">{t("chat.preview.updated")}</Badge></motion.span>}
              </AnimatePresence>
              <div ref={corner} className={cn("transition-opacity duration-base group-hover/page:opacity-100 has-focus-visible:opacity-100 touch:opacity-100", isUpdated || isKeyboardInside ? "opacity-100" : "opacity-0")}>
                <IconButton look="floating" size="row" label={t("chat.preview.fullScreen")} onClick={() => setFullScreen(true)}><Maximize2 size={14} /></IconButton>
              </div>
            </div>
          )}
          {frames.map(({ key, doc }) => (
            <div key={key} aria-hidden={key !== drawn?.key || undefined} className={key === drawn?.key ? "w-full" : "pointer-events-none absolute inset-x-0 top-0 opacity-0"}>
              <AppFrame doc={doc} botId={botId} threadId={threadId} title={title} height={height ?? PAGE_HEIGHT.start} maxHeight={PAGE_HEIGHT.most} handle={page.frame}
                onHeight={(next) => {
                  page.onHeight(next);
                  const frame = page.frame.current;
                  if (frame && current && key === current.key) setDrawn((last) => last?.key === key ? last : { ...current, frame });
                }}
                onBackground={(isOwn) => setBackgrounds((known) => ({ ...known, [key]: isOwn }))}
                onProblem={page.onProblem} onTeardownRequested={page.onTeardownRequested} />
            </div>
          ))}
        </div>
      )}
      {isFullScreen && drawn && (
        <PageFullScreen payload={payload} messageId={id} maker={maker} botId={botId} threadId={threadId} newest={drawn.frame} newestKey={drawn.key} newestHasBackground={hasOwnBackground}
          onForward={onForward} onReload={reload} onClose={() => setFullScreen(false)} />
      )}
    </div>
  );
}
