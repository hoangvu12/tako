import { useEffect, useRef, useState, type ReactNode } from "react";
import { WIPE_MS } from "@/components/molecules/WipeStack";
import "./phone-wipe.css";

export function PhoneWipe({ at, layer, onSwap }: { at: string; layer: (at: string, live: boolean) => ReactNode; onSwap: () => void }) {
  const [shown, setShown] = useState(at);
  const [wipe, setWipe] = useState<{ from: string; id: number } | null>(null);
  if (at !== shown) {
    setShown(at);
    setWipe({ from: shown, id: (wipe?.id ?? 0) + 1 });
  }
  const swapped = useRef(onSwap);
  swapped.current = onSwap;
  useEffect(() => {
    if (!wipe) return;
    swapped.current();
    const timer = window.setTimeout(() => setWipe((current) => (current?.id === wipe.id ? null : current)), WIPE_MS + 50);
    return () => window.clearTimeout(timer);
  }, [wipe]);
  return (
    <div className="phone-wipe" data-wiping={wipe ? "" : undefined}>
      <div className="phone-wipe-layer" data-wipe={wipe ? "in" : undefined}>{layer(at, true)}</div>
      {wipe && (
        <div key={`out:${wipe.id}`} aria-hidden="true" inert className="phone-wipe-layer" data-wipe="out"
          onAnimationEnd={(event) => { if (event.target === event.currentTarget) setWipe((current) => (current?.id === wipe.id ? null : current)); }}>
          {layer(wipe.from, false)}
        </div>
      )}
    </div>
  );
}
