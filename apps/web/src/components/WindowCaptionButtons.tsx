import { useEffect, useState, type CSSProperties } from "react";
import { Minus, Square, Copy, X } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

/** Drawn by the renderer because the WCO overlay API cannot style hover. They stand at the right end of the page's top row,
 * and each fills its height, so the window's corner closes a maximised window. */
export function WindowCaptionButtons({ visible }: { visible: boolean }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const controls = window.duskDesktop?.windowControls;
    if (!controls) return;
    let alive = true;
    void controls.state().then(({ maximized }) => {
      if (alive) setMaximized(maximized);
    });
    const unsubscribe = controls.onMaximizedChanged((value) => setMaximized(value));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  if (!visible) return null;
  const controls = window.duskDesktop?.windowControls;

  // SAFETY: Electron's -webkit-app-region is not in React's CSSProperties type; the renderer accepts it as an inline
  // style.
  const noDrag = { WebkitAppRegion: "no-drag" } as CSSProperties;
  const captionButton = "group flex h-full w-10 items-center justify-center text-ink-secondary hover:text-ink";
  const face = "flex h-8 w-10 items-center justify-center rounded-lg group-hover:bg-raised group-active:bg-raised/60";

  return (
    <div
      aria-hidden
      style={noDrag}
      // z-40: above docked panels (z-20/z-40, earlier in the DOM); centre-screen modals (z-50) still paint over.
      data-window-buttons=""
      className="absolute right-0 top-0 z-40 flex h-[60px]"
    >
      <button
        type="button"
        aria-label={t("window.minimize")}
        title={t("window.minimize")}
        className={captionButton}
        onClick={() => void controls?.minimize()}
      >
        <span className={face}><Minus size={14} /></span>
      </button>
      <button
        type="button"
        aria-label={maximized ? t("window.restore") : t("window.maximize")}
        title={maximized ? t("window.restore") : t("window.maximize")}
        className={captionButton}
        onClick={() => void controls?.toggleMaximize()}
      >
        <span className={face}>{maximized ? <Copy size={11} /> : <Square size={11} />}</span>
      </button>
      <button
        type="button"
        aria-label={t("window.close")}
        title={t("window.close")}
        className={cn(captionButton, "w-12 pe-2 hover:text-danger")}
        onClick={() => void controls?.close()}
      >
        <span className={cn(face, "group-hover:bg-danger/25 group-active:bg-danger/25")}><X size={15} /></span>
      </button>
    </div>
  );
}
