import { useState } from "react";

import { cn } from "@/lib/cn";
import { setSidebarFooterSlot } from "@/lib/sidebar-footer-slot";
import { useStore } from "@/state/store";

import { useWorkspacePlace, type WorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { ConnectAppsButton, useSidebarApps } from "./SidebarConnectApps";
import { SidebarProfileMenu, useSimpleAccount, type ArchivedBots } from "./SidebarProfileMenu";
import { SpotView, useSidebarSpot } from "./SidebarSpot";

export function useSimplePlace(): WorkspacePlace {
  const { state } = useStore();
  return useWorkspacePlace({ cloudHome: state.config?.cloudHome === true });
}

export function SidebarPlaceStatus({ place, className }: { place: WorkspacePlace; className?: string }) {
  return place.error ? <p role="alert" className={cn("text-[12px] text-danger", className)}>{place.error}</p> : null;
}

export function SidebarFooter({ owner = null, archived }: { owner?: string | null; archived?: ArchivedBots }) {
  const place = useSimplePlace();
  const account = useSimpleAccount(place, owner, archived);
  const apps = useSidebarApps();
  const spot = useSidebarSpot();
  const [appsEngaged, setAppsEngaged] = useState(false);
  return (
    <div data-sidebar-footer="simple" className="px-3 pb-4">
      <SidebarPlaceStatus place={place} className="mb-2 px-1" />
      <div ref={setSidebarFooterSlot} data-sidebar-footer-slot="" className="empty:hidden" />
      <SpotView className="mb-1.5" state={spot} />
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
