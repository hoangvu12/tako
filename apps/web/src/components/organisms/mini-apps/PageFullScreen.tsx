import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Crosshair, Forward, Info, MoreHorizontal, RotateCw, X } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { BotName } from "@/components/atoms/tako/BotName";
import { TextButton } from "@/components/atoms/TextButton";
import { Dropdown } from "@/components/molecules/Dropdown";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { opensAsDrawer, Window, WindowPresence } from "@/components/molecules/Window";
import { useCaptionChrome } from "@/components/organisms/app-frame/DesktopCapabilities";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAppPage } from "@/state/server-data/app-pages";
import { useStore, type Bot } from "@/state/store";
import type { AppDocument, AppPayload } from "../../../../../../packages/shared/app";
import { readPageSignal } from "../../../../../../packages/shared/app-frame/page-signals";
import { AppFrame, type AppFrameHandle } from "./AppFrame";
import { PageAbout } from "./PageAbout";
import { PageLine } from "./PageLine";
import { usePagePoint, usePageVersion } from "./page-tools";

export interface PageMaker { botId: string; name: string; color?: Bot["color"] }

const NAME = "\u0000";

function FromBot({ maker }: { maker: PageMaker }) {
  const { state } = useStore();
  const bot = state?.bots?.find(({ id }) => id === maker.botId) ?? (maker.color && { ...maker, color: maker.color });
  const [before, after] = t("inbox.from", { name: NAME }).split(NAME);
  return <span className="min-w-0 truncate">{before}{bot ? <BotName bot={bot} /> : maker.name}{after}</span>;
}

function NewestPage({ frame, isHidden }: { frame: RefObject<AppFrameHandle | null>; isHidden: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const held = frame.current;
    held?.moveTo(stage.current);
    return () => held?.moveTo(null);
  }, [frame]);
  return <div ref={stage} className={cn("h-full w-full", isHidden && "hidden")} />;
}

export function PageFullScreen({ payload, messageId, maker, botId, threadId, newest, newestKey, newestHasBackground, onForward, onReload, onClose }: {
  payload: AppPayload;
  messageId: string;
  maker: PageMaker;
  botId: string;
  threadId: string;
  newest: RefObject<AppFrameHandle | null>;
  newestKey: number;
  newestHasBackground: boolean;
  onForward?: () => void;
  onReload: () => void;
  onClose: () => void;
}) {
  const { title, doc } = payload;
  const [isPhone] = useState(opensAsDrawer);
  const { dragProps, noDragStyle } = useCaptionChrome();
  const [isAboutOpen, setAboutOpen] = useState(false);
  const version = usePageVersion(payload);
  const asked = useAppPage(version.latest ? null : { threadId, messageId, source: "html", doc, olderRev: version.rev });
  const [earlier, setEarlier] = useState<{ doc: AppDocument; hasOwnBackground: boolean } | null>(null);
  useEffect(() => setEarlier(asked.page && { doc: asked.page, hasOwnBackground: false }), [asked.page]);
  const earlierFrame = useRef<AppFrameHandle | null>(null);
  const frame = () => (version.latest ? newest : earlierFrame).current?.iframe;
  const point = usePagePoint({ frame, threadId, appId: messageId, rev: version.rev, title, picked: onClose });

  const leave = useRef(onClose);
  leave.current = () => { if (point.pointing) point.stop(); else onClose(); };
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if ([newest, earlierFrame].some(({ current }) => readPageSignal(event, current?.iframe?.contentWindow)?.kind === "escape")) leave.current();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [newest]);

  const hasOwnBackground = version.latest ? newestHasBackground : Boolean(earlier?.hasOwnBackground);
  const versionWords = (rev: number) => t(isPhone ? "chat.preview.version" : "chat.preview.versionLong", { n: rev + 1 });
  const versions = Array.from({ length: version.last - version.first + 1 }, (_, back) => version.last - back)
    .map((rev) => ({ value: String(rev), label: versionWords(rev), ...(rev === version.last ? { note: t("chat.preview.newest") } : {}) }));
  const rows: MenuRow[] = [
    ...(isPhone ? [{ key: "point", icon: <Crosshair size={16} />, label: t("chat.preview.pointPart"), onSelect: point.toggle }] : []),
    ...(onForward ? [{ key: "forward", icon: <Forward size={16} className="rtl:-scale-x-100" />, label: t("chat.forward"), onSelect: onForward }] : []),
    { key: "reload", icon: <RotateCw size={16} />, label: t("html.reload"), onSelect: () => { version.show(null); onReload(); } },
    { key: "about", icon: <Info size={16} />, label: t("chat.preview.about"), startsGroup: true, onSelect: () => setAboutOpen(true) },
  ];

  return (
    <Window size="screen" aria-label={title} data-page-fullscreen={messageId} onClose={onClose} onEscape={() => leave.current()} className="flex flex-col bg-app pt-[var(--safe-area-inset-top,env(safe-area-inset-top,0px))]">
      <div {...dragProps} className={cn("flex h-[60px] shrink-0 items-center gap-2", isPhone ? "px-4" : "ps-6 pe-[max(24px,var(--caption-room,0px))]")}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-lead font-semibold text-ink"><bdi dir="auto">{title}</bdi></div>
          <div role="status" className="flex h-5 min-w-0 items-center text-label text-ink-secondary" style={noDragStyle}>
            {point.pointing ? <span className="truncate">{t(isPhone ? "chat.preview.pointHintTouch" : "chat.preview.pointHint")}</span>
              : version.latest ? <FromBot maker={maker} />
              : <TextButton look="accent" className="-ms-1.5" onClick={() => version.show(null)}>{t("chat.preview.latest")}</TextButton>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2" style={noDragStyle}>
          {versions.length > 1 && !(isPhone && point.pointing) && <Dropdown value={String(version.rev)} options={versions} onValueChange={(rev) => version.show(Number(rev))} data-page-version="" />}
          {!isPhone && <Button size="row" look={point.pointing ? "primary" : "secondary"} icon={<Crosshair />} aria-pressed={point.pointing} onClick={point.toggle}>{t("chat.preview.point")}</Button>}
          {isPhone && point.pointing
            ? <IconButton look="primary" size="card" label={t("chat.preview.pointStop")} onClick={point.stop}><Crosshair size={16} /></IconButton>
            : <Menu label={t("chat.more")} rows={rows} align="end"><MenuTrigger render={<IconButton look="floating" size="card" label={t("chat.more")}><MoreHorizontal size={16} /></IconButton>} /></Menu>}
          <IconButton look="floating" size="card" onClick={onClose} data-autofocus="" label={t("chat.preview.exitFullScreen")}><X size={16} /></IconButton>
        </div>
      </div>
      <div className={cn("min-h-0 flex-1 pt-2", isPhone ? !hasOwnBackground && "px-4" : "px-6 pb-6")}>
        <div className={cn("relative mx-auto h-full w-full min-[1400px]:max-w-[1120px]", hasOwnBackground && !isPhone && "overflow-hidden rounded-card")}>
          {!version.latest && !earlier && <PageLine title={title} state={asked.failure ? "offline" : "loading"} onOpen={() => void asked.askAgain()} />}
          <NewestPage key={newestKey} frame={newest} isHidden={!version.latest} />
          {!version.latest && earlier && (
            <AppFrame key={earlier.doc.rev} fill doc={earlier.doc} botId={botId} threadId={threadId} title={title} height={600} handle={earlierFrame}
              onHeight={() => {}} onProblem={() => {}} onTeardownRequested={onClose}
              onBackground={(isOwn) => setEarlier((shown) => shown && { ...shown, hasOwnBackground: isOwn })} />
          )}
        </div>
      </div>
      <WindowPresence>{isAboutOpen && <PageAbout key="about" page={payload} onClose={() => setAboutOpen(false)} />}</WindowPresence>
    </Window>
  );
}
