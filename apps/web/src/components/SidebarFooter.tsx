import { useState } from "react";

import { cn } from "@/lib/cn";
import { setSidebarFooterSlot } from "@/lib/sidebar-footer-slot";

import { useWorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { ConnectAppsButton, useSidebarApps } from "./SidebarConnectApps";
import { SidebarProfileMenu, useSimpleAccount, type ArchivedBots } from "./SidebarProfileMenu";
import { SpotView, useSidebarSpot } from "./SidebarSpot";

export function SidebarFooter({ rail, archived }: { rail: boolean; archived?: ArchivedBots }) {
  const place = useWorkspacePlace();
  const account = useSimpleAccount(place, archived);
  const apps = useSidebarApps();
  const spot = useSidebarSpot();
  const [appsEngaged, setAppsEngaged] = useState(false);
  const placeError = (className: string) => place.error ? <p role="alert" className={cn("text-danger", className)}>{place.error}</p> : null;
  if (rail) {
    return (
      <div data-sidebar-rail-footer="" className="relative flex flex-col items-center gap-2 px-2 pb-4 pt-2">
        <SpotView round state={spot} />
        <ConnectAppsButton circle apps={apps} />
        <SidebarProfileMenu iconOnly rail simple={account} />
        {placeError("absolute bottom-3 left-full z-40 ml-2 w-56 rounded-md bg-menu px-2 py-1 text-[11px] shadow-lg")}
      </div>
    );
  }
  return (
    <div data-sidebar-footer="simple" className="px-3 pb-4">
      {placeError("mb-2 px-1 text-[12px]")}
      <div ref={setSidebarFooterSlot} data-sidebar-footer-slot="" className="empty:hidden" />
      <SpotView className="mb-2" state={spot} />
      <div className="flex items-center gap-1.5" onPointerLeave={() => setAppsEngaged(false)}>
        {apps.connected ? <>
          <div className="me-auto min-w-0"><SidebarProfileMenu simple={account} named nameHidden={appsEngaged} /></div>
          <ConnectAppsButton circle apps={apps} engaged={appsEngaged} onEngage={setAppsEngaged} />
        </> : <>
          <div className="shrink-0"><SidebarProfileMenu simple={account} /></div>
          <ConnectAppsButton circle={false} apps={apps} />
        </>}
      </div>
    </div>
  );
}
