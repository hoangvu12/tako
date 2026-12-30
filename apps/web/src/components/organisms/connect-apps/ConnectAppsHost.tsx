import { Suspense, useEffect, useRef, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { lazyScreen, TeamLibraryPanel } from "@/components/organisms/app-frame/lazy-screens";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { sheetsUp } from "@/mobile/chrome";
import { Sheet } from "@/mobile/Sheet";
import { SheetPush } from "@/mobile/SheetPush";
import { markTemplatesHandoff, openTemplates } from "@/components/organisms/onboarding/SidebarTemplates";
import { closeConnectApps, useConnectApps, type ConnectAppsState } from "./open";

const IDLE_PREFETCH_MS = 4_000;
const ConnectAppsWindow = lazyScreen("ConnectAppsWindow", async () => (await import("./ConnectAppsWindow")).ConnectAppsWindow);
const AppsKeptReady = lazyScreen("AppsKeptReady", async () => (await import("./AppsKeptReady")).AppsKeptReady);

const hosts: Array<(owns: boolean) => void> = [];
const settle = () => hosts.forEach((own, index) => own(index === 0));

export function ConnectAppsHost() {
  const now = useConnectApps();
  const { open } = now;
  const [first, setFirst] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [idle, setIdle] = useState(false);
  const appsCanBeKept = AppsKeptReady.useLoaded(idle) === "ready";
  const lastOpen = useRef<ConnectAppsState | null>(null);
  const prevOpen = useRef(false);
  const phoneMode = useRef<"push" | "sheet">("sheet");
  const phone = phoneApp();
  if (open) {
    lastOpen.current = now;
    if (phone && !prevOpen.current) {
      const sheetVisible = sheetsUp.count > 0 || sheetsUp.system || Boolean(document.querySelector(".mobile-sheet-layer"));
      phoneMode.current = sheetVisible ? "push" : "sheet";
    }
  }
  prevOpen.current = open;
  useEffect(() => {
    hosts.push(setFirst);
    settle();
    return () => {
      hosts.splice(hosts.indexOf(setFirst), 1);
      settle();
    };
  }, []);
  useEffect(() => {
    if (!first) return;
    const prepare = () => { preloadConnectApps(); setIdle(true); };
    if (typeof window.requestIdleCallback === "function") {
      const asked = window.requestIdleCallback(prepare, { timeout: IDLE_PREFETCH_MS });
      return () => window.cancelIdleCallback(asked);
    }
    const timer = setTimeout(prepare, IDLE_PREFETCH_MS);
    return () => clearTimeout(timer);
  }, [first]);
  if (!first) return null;
  const openTemplatesWindow = () => {
    closeConnectApps();
    if (!openTemplates(true)) { markTemplatesHandoff(); setTemplates(true); }
  };
  const shown = open ? now : lastOpen.current;
  const appsWindow = shown && (
    <OnBotDevice key={shown.device?.id} of={{ id: "", device: shown.device }}>
      <ConnectAppsWindow page={shown.page} nonce={shown.nonce} onClose={closeConnectApps} onTemplates={openTemplatesWindow} />
    </OnBotDevice>
  );
  const phoneWindow = <Suspense fallback={<div className="h-full w-full bg-(--m-sheet-page)" />}>{appsWindow}</Suspense>;
  return (
    <>
      {idle && appsCanBeKept && <AppsKeptReady />}
      {phone ? (
        shown && (phoneMode.current === "push" ? (
          <SheetPush open={open} onClose={closeConnectApps} label={t("connectApps.title")} bare flush>
            {phoneWindow}
          </SheetPush>
        ) : (
          <Sheet open={open} onClose={closeConnectApps} label={t("connectApps.title")} full flush bodyClassName="overflow-hidden pt-0! pb-0">
            {phoneWindow}
          </Sheet>
        ))
      ) : <WindowPresence>{open && appsWindow}</WindowPresence>}
      <WindowPresence>
        {templates && <TeamLibraryPanel key="templates" onClose={() => setTemplates(false)} onImported={() => setTemplates(false)} />}
      </WindowPresence>
    </>
  );
}

export function preloadConnectApps(): void {
  void ConnectAppsWindow.preload().catch(() => {});
  void TeamLibraryPanel.preload().catch(() => {});
}
