import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/i18n";
import { savedInWindow } from "@/lib/saved";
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
      console.warn(`[lazy-screens] ${name} could not be loaded; reloading the window fetches it again.`, error);
      reloadOnce(name);
      throw error;
    },
  ));
  function useLoaded(wanted: boolean): Loaded {
    const [loaded, setLoaded] = useState<Loaded>(() => ready ? "ready" : "loading");
    const isReady = loaded === "ready";
    useEffect(() => {
      if (!wanted || isReady) return;
      let live = true;
      void preload().then(
        () => { if (live) setLoaded("ready"); },
        () => { if (live) setLoaded("failed"); },
      );
      return () => {
        live = false;
      };
    }, [wanted, isReady]);
    return loaded;
  }
  function Screen(props: P) {
    const loaded = useLoaded(true);
    const Ready = ready;
    if (Ready && loaded === "ready") return <Ready {...props} />;
    return loaded === "failed" ? <ScreenUnavailable /> : null;
  }
  return Object.assign(Screen, { preload, useLoaded });
}

const RELOADED_KEY = "tako.screenReload";

function reloadOnce(name: string) {
  try {
    const last = Number(savedInWindow().getItem(RELOADED_KEY) ?? 0);
    if (Date.now() - last < 60_000) return;
    savedInWindow().setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    return;
  }
  console.warn(`[lazy-screens] reloading once for ${name}`);
  window.location.reload();
}

function ScreenUnavailable() {
  return createPortal(
    <div
      role="alert"
      data-screen-unavailable
      className="fixed bottom-4 left-1/2 z-cover flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-window bg-menu py-2 pe-2 ps-3.5 text-label text-ink shadow-[0_8px_24px_rgb(0_0_0/0.12)] outline-[0.5px] outline-offset-[-0.5px] outline-transparent [outline-style:solid]"
    >
      <span>{t("screenLoad.failedShort")}</span>
      <Button size="row"
        onClick={() => window.location.reload()}
      >
        {t("screenLoad.reload")}
      </Button>
    </div>,
    document.body,
  );
}

