import { useEffect, useRef, useState } from "react";
import { BotAvatar, type BotAvatarProps } from "@/components/atoms/Avatar";

const ROWS_DRAWN_AT_ONCE = 12;

export function LazyMenuAvatar({ row, selected, ...avatar }: BotAvatarProps & { row: number; selected: boolean; size: number }) {
  const place = useRef<HTMLSpanElement>(null);
  const drawNow = row < ROWS_DRAWN_AT_ONCE || selected || Boolean(avatar.bot.avatarUrl);
  const [drawn, setDrawn] = useState(drawNow);
  if (drawNow && !drawn) setDrawn(true);
  useEffect(() => {
    if (drawn) return;
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setDrawn(true); },
      { root: place.current!.closest("[role=listbox]"), rootMargin: "300px 0px" });
    observer.observe(place.current!);
    return () => observer.disconnect();
  }, [drawn]);
  if (drawn) return <BotAvatar {...avatar} />;
  return <span ref={place} role="img" aria-label={avatar.bot.name} className="inline-flex shrink-0 align-middle" style={{ width: avatar.size, height: avatar.size }} />;
}
