import { useEffect, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";

export type StartFreshBridge = NonNullable<NonNullable<Window["takoDesktop"]>["startFresh"]>;

const StartFreshDialog = lazyScreen("StartFreshDialog", async () => (await import("./StartFresh")).StartFreshDialog);

const OPEN_EVENT = "tako:start-fresh";
export const openStartFresh = () => window.dispatchEvent(new Event(OPEN_EVENT));

export function StartFreshHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);
  const bridge = window.takoDesktop?.startFresh;
  return <WindowPresence>{open && bridge && <StartFreshDialog key="start-fresh" bridge={bridge} onClose={() => setOpen(false)} />}</WindowPresence>;
}
