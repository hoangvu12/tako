import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/i18n";
import { loadWhenServed, reloadForStaleChunks } from "@/lib/stale-chunks";
import { Button } from "@/components/atoms/Button";

// Not React.lazy: it suspends on every first render even with the chunk loaded (React holds a commit after a fallback
// up to 300 ms) and rethrows a failed import on every render. Chromium before 156 keeps a failed import()
// and rejects every later one without fetching again.

type Loaded = "loading" | "ready" | "failed";

export type LazyScreen<P> = ((props: P) => ReactNode) & {
  preload: () => Promise<ComponentType<P>>;
  useLoaded: (wanted: boolean) => Loaded;
};

export function lazyScreen<Props>(
  name: string,
  load: () => Promise<(props: Props) => ReactNode>,
): LazyScreen<NonNullable<Props>> {
  type P = NonNullable<Props>;
  let ready: ComponentType<P> | undefined;
  let loading: Promise<ComponentType<P>> | undefined;
  const preload = () => (loading ??= load().then(
    (component) => (ready = component as ComponentType<P>),
    (error: unknown) => {
      loading = undefined;
      console.warn(`[lazy-screens] ${name} could not be loaded.`, error);
      throw error;
    },
  ));
  function useProgress(wanted: boolean): Loaded | "away" {
    const [loaded, setLoaded] = useState<Loaded | "away">(() => ready ? "ready" : "loading");
    const isReady = loaded === "ready";
    useEffect(() => {
      if (!wanted || isReady) return;
      let live = true;
      void loadWhenServed(preload, () => { if (live) setLoaded("away"); }).then(
        () => { if (live) setLoaded("ready"); },
        () => {
          if (!live) return;
          setLoaded("failed");
          reloadForStaleChunks();
        },
      );
      return () => {
        live = false;
      };
    }, [wanted, isReady]);
    return loaded;
  }
  function useLoaded(wanted: boolean): Loaded {
    const loaded = useProgress(wanted);
    return loaded === "away" ? "loading" : loaded;
  }
  function Screen(props: P) {
    const loaded = useProgress(true);
    const Ready = ready;
    if (Ready && loaded === "ready") return <Ready {...props} />;
    return loaded === "failed" || loaded === "away" ? <ScreenUnavailable away={loaded === "away"} /> : null;
  }
  return Object.assign(Screen, { preload, useLoaded });
}

function ScreenUnavailable({ away }: { away: boolean }) {
  return createPortal(
    <div
      role={away ? "status" : "alert"}
      data-screen-unavailable
      className="fixed bottom-24 left-1/2 z-cover flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-window bg-menu py-2 pe-2 ps-3.5 text-label text-ink shadow-[0_8px_24px_rgb(0_0_0/0.12)] outline-[0.5px] outline-offset-[-0.5px] outline-transparent [outline-style:solid]"
    >
      <span className={away ? "py-1 pe-1.5" : undefined}>{t(away ? "screenLoad.away" : "screenLoad.failedShort")}</span>
      {!away && <Button size="row"
        onClick={() => window.location.reload()}
      >
        {t("screenLoad.reload")}
      </Button>}
    </div>,
    document.body,
  );
}

