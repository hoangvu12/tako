import { useMemo } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

import { useAppCards } from "@/components/organisms/connect-apps/useBotApps";
import { connectedAppIds, useConnectedApps } from "@/state/server-data/connected-apps";
import { Pressable } from "@/components/atoms/Pressable";
import type { AppCard, TileArt } from "@/components/atoms/icons/ServiceIcon";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import notionMark from "@/assets/notion-mark.svg";
import { Icon } from "@/components/atoms/icons/Icon";
import { GROK_HOVER_TINT, SIMPLE_TOP_BUTTON } from "@/components/organisms/sidebar/SidebarSimpleTop";
import { ConnectAppsHost, openConnectApps, preloadConnectApps, useConnectApps } from "@/components/organisms/connect-apps";

export type AppFace = Pick<AppCard, "slug" | "label" | "logo" | "domain"> & Pick<TileArt, "image">;

export const POPULAR_APPS: readonly AppFace[] = [
  { slug: "gmail", label: "Gmail", logo: null, domain: "mail.google.com" },
  { slug: "notion", label: "Notion", logo: null, domain: "notion.so" },
  { slug: "figma", label: "Figma", logo: null, domain: "figma.com" },
];

const MORE_APPS: readonly AppFace[] = [
  { slug: "linear", label: "Linear", logo: null, domain: "linear.app" },
  { slug: "github", label: "GitHub", logo: null, domain: "github.com" },
  { slug: "googledrive", label: "Google Drive", logo: "https://ssl.gstatic.com/images/branding/product/2x/drive_2020q4_48dp.png", domain: "drive.google.com" },
  { slug: "googlecalendar", label: "Google Calendar", logo: "https://ssl.gstatic.com/calendar/images/dynamiclogo_2020q4/calendar_31_2x.png", domain: "calendar.google.com" },
];

export const APP_FACES = 3;
export const FOLD_AT = 4;

export function appFaces(connected: readonly string[], cards: ReadonlyMap<string, AppFace>): AppFace[] {
  const taken = new Set(connected);
  return [...POPULAR_APPS, ...MORE_APPS].filter((app) => !taken.has(app.slug)).slice(0, APP_FACES).map((app) => {
    const card = cards.get(app.slug);
    const art = appLogo(app.slug, app.label);
    return { ...app, ...(card?.logo ? { logo: card.logo } : {}), ...(art ? { image: art.src } : {}) };
  });
}

export interface SidebarApps {
  faces: AppFace[];
  connected: boolean;
}

export function useSidebarApps(): SidebarApps {
  const { accounts } = useConnectedApps();
  const cards = useAppCards();
  return useMemo(() => {
    const connected = connectedAppIds(accounts);
    return { faces: appFaces(connected, cards), connected: connected.length >= FOLD_AT };
  }, [accounts, cards]);
}

export const BARE_MARK_SCALE = (18 / 20) * (36 / 64);

const INK_MARKS: Readonly<Record<string, string>> = { notion: notionMark };

function AppFaceIcon({ face, className }: { face: AppFace; className?: string }) {
  const ink = INK_MARKS[face.slug];
  const mark = 20 * BARE_MARK_SCALE;
  return (
    <span data-app-face={face.slug} className={cn("flex size-[22px] shrink-0 items-center justify-center rounded-[7px] bg-composer p-px", className)}>
      {ink
        ? <span className="flex size-5 items-center justify-center"><span data-ink-mark="" className="bg-ink" style={{ width: mark, height: mark, maskImage: `url("${ink}")`, maskSize: "contain", maskRepeat: "no-repeat", maskPosition: "center" }} /></span>
        : <span className="flex size-5 items-center justify-center overflow-hidden rounded-md"><img src={face.image ?? face.logo ?? undefined} alt="" draggable={false} width={18} height={18} className="object-contain" /></span>}
    </span>
  );
}

export function ConnectAppsButton({ circle, faces }: { circle: boolean; faces: AppFace[] }) {
  const open = useConnectApps().open;
  const label = t("sidebar.connectApps");
  return (
    <>
    <Pressable
      data-tour="nav-apps"
      data-sidebar-nav="apps"
      aria-pressed={circle ? undefined : open}
      title={circle ? label : undefined}
      aria-label={circle ? label : undefined}
      onPointerEnter={preloadConnectApps}
      onFocus={preloadConnectApps}
      onClick={() => openConnectApps()}
      className={circle ? SIMPLE_TOP_BUTTON
        : cn("flex h-9 max-w-[calc(100%-46px)] shrink-0 grow items-center justify-center rounded-full border border-ink/[0.08] bg-composer ps-3.5 text-label font-medium leading-5 tracking-[0.01em] text-ink", faces.length ? "pe-3" : "pe-4", GROK_HOVER_TINT)}
    >
      {circle ? <span aria-hidden="true" className="flex size-5 items-center justify-center"><Icon name="grid-plus" size={16} /></span> : <>
        <span className="min-w-0 truncate">{label}</span>
        {faces.length > 0 && <span aria-hidden="true" className="flex h-[22px] w-0 max-w-15 grow flex-wrap overflow-hidden before:h-full before:w-1.5">
          {faces.map((face, index) => <AppFaceIcon key={face.slug} face={face} className={cn(index > 0 && "-ms-[6px]")} />)}
        </span>}
      </>}
    </Pressable>
    <ConnectAppsHost />
    </>
  );
}
