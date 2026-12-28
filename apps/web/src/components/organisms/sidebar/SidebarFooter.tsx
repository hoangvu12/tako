import { memo, useState } from "react";

import { cn } from "@/lib/cn";
import { setSidebarFooterSlot } from "@/lib/sidebar-footer-slot";

import { useWorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { ConnectAppsButton, useSidebarApps } from "./SidebarConnectApps";
import { useAutomationNeedingYou } from "./SidebarFooterNav";
import { SidebarProfileMenu } from "./SidebarProfileMenu";
import { SpotView, useSidebarSpot } from "./SidebarSpot";

export const SidebarFooter = memo(function SidebarFooter({ rail }: { rail: boolean; locale: string }) {
  const place = useWorkspacePlace();
  const needsYou = useAutomationNeedingYou();
  const apps = useSidebarApps();
  const spot = useSidebarSpot();
  const [appsEngaged, setAppsEngaged] = useState(false);
  const placeError = (className: string) => place.error ? <p role="alert" className={cn("text-danger", className)}>{place.error}</p> : null;
  const account = (
    <div key="account" className={rail ? undefined : apps.connected ? "me-auto min-w-0" : "shrink-0"}>
      <SidebarProfileMenu account={{ place, needsYou }} named={!rail && apps.connected} nameHidden={appsEngaged} />
    </div>
  );
  const connect = <ConnectAppsButton key="apps" circle={rail || apps.connected} apps={apps} {...(!rail && apps.connected ? { engaged: appsEngaged, onEngage: setAppsEngaged } : {})} />;
  return (
    <div {...(rail ? { "data-sidebar-rail-footer": "" } : { "data-sidebar-footer": "simple" })} className={rail ? "relative flex flex-col items-start gap-2 pb-4 pl-5 pt-2" : "px-3 pb-4"}>
      {!rail && placeError("mb-2 px-1 text-[12px]")}
      {!rail && <div ref={setSidebarFooterSlot} data-sidebar-footer-slot="" className="empty:hidden" />}
      <SpotView round={rail} className={rail ? undefined : "mb-2"} state={spot} />
      <div className={rail ? "flex flex-col items-start gap-2" : "flex items-center gap-1.5"} onPointerLeave={() => setAppsEngaged(false)}>
        {rail ? [connect, account] : [account, connect]}
      </div>
      {rail && placeError("absolute bottom-3 left-full z-40 ml-2 w-56 rounded-md bg-menu px-2 py-1 text-[11px] shadow-lg")}
    </div>
  );
});
