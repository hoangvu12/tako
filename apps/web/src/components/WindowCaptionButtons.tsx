import { useEffect, useState, type CSSProperties } from "react";
import { Minus, Square, Copy, X } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useDesktopCapabilities } from "./DesktopCapabilities";

/** Drawn by the renderer because the WCO overlay API cannot style hover. A native modal <dialog> makes the rest of the
 * page inert, so each one draws its own. */
export function WindowCaptionButtons() {
  const { capabilities } = useDesktopCapabilities();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const controls = window.takoDesktop?.windowControls;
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

  const controls = window.takoDesktop?.windowControls;
  if (capabilities.windowChrome !== "win-caption" || !controls) return null;

  // SAFETY: Electron's -webkit-app-region is not in React's CSSProperties type; the renderer accepts it as an inline
  // style.
  const noDrag = { WebkitAppRegion: "no-drag" } as CSSProperties;
  const captionButton = "group flex h-full w-10 items-center justify-center text-ink-secondary hover:text-ink";
  const face = "flex h-8 w-10 items-center justify-center rounded-lg group-hover:bg-raised group-active:bg-raised/60";

  return (
    <div
      aria-hidden
      data-window-buttons=""
      style={noDrag}
      onMouseDown={(event) => event.preventDefault()}
      className="fixed right-0 top-0 z-[110] flex h-[60px]"
    >
      <button
        type="button"
        aria-label={t("window.minimize")}
        title={t("window.minimize")}
        className={captionButton}
        onClick={() => void controls.minimize()}
      >
        <span className={face}><Minus size={14} /></span>
      </button>
      <button
        type="button"
        aria-label={maximized ? t("window.restore") : t("window.maximize")}
        title={maximized ? t("window.restore") : t("window.maximize")}
        className={captionButton}
        onClick={() => void controls.toggleMaximize()}
      >
        <span className={face}>{maximized ? <Copy size={11} /> : <Square size={11} />}</span>
      </button>
      <button
        type="button"
        aria-label={t("window.close")}
        title={t("window.close")}
        className={cn(captionButton, "w-12 pe-2 hover:text-danger")}
        onClick={() => void controls.close()}
      >
        <span className={cn(face, "group-hover:bg-danger/25 group-active:bg-danger/25")}><X size={15} /></span>
      </button>
    </div>
  );
}
