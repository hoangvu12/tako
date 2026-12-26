import { useEffect, useState, type RefObject } from "react";

export function ScrollThumb({ scroller, watch, className }: { scroller: RefObject<HTMLDivElement | null>; watch: string; className: string }) {
  const thumb = useScrollThumb(scroller, watch);
  if (!thumb) return null;
  return (
    <div role="presentation" className={className} data-scrolling={thumb.scrolling ? "" : undefined}>
      <div style={{ top: thumb.top, height: thumb.height }} />
    </div>
  );
}

function useScrollThumb(scroller: RefObject<HTMLDivElement | null>, key: string) {
  const [thumb, setThumb] = useState<{ top: number; height: number; scrolling: boolean } | null>(null);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = (scrolling: boolean) => {
      const { scrollHeight, clientHeight, scrollTop } = element;
      if (scrollHeight <= clientHeight + 1) { setThumb(null); return; }
      const track = clientHeight - 6;
      const height = Math.max(20, (clientHeight / scrollHeight) * track);
      setThumb({ top: (scrollTop / (scrollHeight - clientHeight)) * (track - height), height, scrolling });
    };
    const onScroll = () => {
      measure(true);
      clearTimeout(timer);
      timer = setTimeout(() => measure(false), 800);
    };
    measure(false);
    element.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [scroller, key]);
  return thumb;
}
