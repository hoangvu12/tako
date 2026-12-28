import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { reducedMotion } from "@/lib/onboarding";

export const WIPE_MS = 200;

export function snapshotLayer(layer: HTMLElement | null): DocumentFragment | null {
  if (!layer) return null;
  const copy = document.createDocumentFragment();
  for (const child of layer.childNodes) copy.append(child.cloneNode(true));
  copy.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
  return copy;
}

export function WipeStack({ at, depth, group, layer }: { at: string; depth: number; group: string; layer: (at: string) => ReactNode }) {
  const [shown, setShown] = useState({ at, depth, group });
  const [wipe, setWipe] = useState<{ direction: "push" | "pop" | "fade"; from: string; scrollTop: number; id: number } | null>(null);
  const live = useRef<HTMLDivElement>(null);
  const still = useRef<{ id: number; copy: DocumentFragment } | null>(null);
  if (at !== shown.at) {
    setShown({ at, depth, group });
    const within = group === shown.group && depth !== shown.depth;
    const scroller = live.current?.querySelector<HTMLElement>("[data-wipe-scroll]");
    const copy = within ? snapshotLayer(live.current) : null;
    still.current = copy ? { id: (wipe?.id ?? 0) + 1, copy } : null;
    setWipe(within ? { direction: reducedMotion() ? "fade" : depth > shown.depth ? "push" : "pop", from: shown.at, scrollTop: scroller?.scrollTop ?? 0, id: (wipe?.id ?? 0) + 1 } : null);
  }
  useLayoutEffect(() => {
    if (shown.group !== group) return;
    live.current?.querySelector<HTMLElement>("[data-wipe-scroll]")?.scrollTo({ top: 0 });
  }, [at, group, shown.group]);
  useEffect(() => {
    if (!wipe) return;
    const active = document.activeElement;
    const heading = live.current?.querySelector<HTMLElement>(".settings-pane-title");
    if (heading && (!active || active === document.body || active.closest("[inert]"))) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
      heading.addEventListener("blur", () => heading.removeAttribute("tabindex"), { once: true });
    }
    const timer = window.setTimeout(() => setWipe((current) => (current?.id === wipe.id ? null : current)), WIPE_MS + 50);
    return () => window.clearTimeout(timer);
  }, [wipe]);
  return (
    <div className="settings-wipe">
      <div ref={live} className="settings-wipe-layer" data-wipe={wipe?.direction}>{layer(at)}</div>
      {wipe && (
        <div
          key={`out:${wipe.id}`}
          aria-hidden="true"
          inert
          className="settings-wipe-layer"
          data-wipe={wipe.direction}
          data-wipe-out=""
          ref={(element) => {
            if (element && still.current?.id === wipe.id && !element.childNodes.length) element.append(still.current.copy);
            const scroller = element?.querySelector<HTMLElement>("[data-wipe-scroll]");
            if (scroller) scroller.scrollTop = wipe.scrollTop;
          }}
        />
      )}
    </div>
  );
}
