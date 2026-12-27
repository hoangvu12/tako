import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motionReduced } from "@/lib/ghost-exit";

export function Collapse({ open, id, className, children }: { open: boolean; id: string; className?: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [height, setHeight] = useState<number | null>(null);
  const [animate, setAnimate] = useState(false);
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) setMounted(true); }, [open]);
  useLayoutEffect(() => {
    const box = inner.current;
    if (!box) return;
    const measure = () => setHeight(box.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [mounted]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div id={id} className="adv-collapse" data-open={open ? "" : undefined} data-animate={animate ? "" : undefined}
      style={{ height: open ? (motionReduced() ? "auto" : height ?? "auto") : 0 }} inert={!open} aria-hidden={open ? undefined : true}>
      <div ref={inner} className={className ? `adv-collapse-inner ${className}` : "adv-collapse-inner"}>{(open || mounted) && children}</div>
    </div>
  );
}
