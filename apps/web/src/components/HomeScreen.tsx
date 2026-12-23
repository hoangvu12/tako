import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import type { HomeView, HomeBridge } from "../../../desktop/home-window.mjs";

export function homeScreenText(view: HomeView | null): string {
  return view?.screen === "moving" ? t("homeScreen.movingNamed", { name: view.name }) : t("reconnect.opening");
}

/** This computer's own screen in the desktop window while its server is stopped for a move. It looks again by itself (main's
 * timer), when the network comes back and when the window comes to the front. */
export function HomeScreen({ bridge }: { bridge: HomeBridge }) {
  const [view, setView] = useState<HomeView | null>(null);
  useEffect(() => {
    let alive = true;
    const show = (next: HomeView) => { if (alive) setView(next); };
    const stop = bridge.onState(show);
    const again = () => { void bridge.retry().then(show).catch(() => {}); };
    void bridge.state().then(show).catch(() => {}).then(again);
    window.addEventListener("online", again);
    window.addEventListener("focus", again);
    return () => { alive = false; stop(); window.removeEventListener("online", again); window.removeEventListener("focus", again); };
  }, [bridge]);
  return (
    <main data-home-screen={view?.screen ?? "opening"} className="flex min-h-screen items-center justify-center bg-app px-6 text-ink" style={{ WebkitAppRegion: "drag" } as React.CSSProperties}>
      <p role="status" className="flex w-full max-w-[420px] items-center gap-2 text-[20px] font-semibold" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}>
        <span aria-hidden="true" className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-transparent border-t-accent" />
        {homeScreenText(view)}
      </p>
    </main>
  );
}
