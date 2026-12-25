import { useEffect, useState } from "react";
import { Star } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Place } from "../../../../../../packages/shared/cards/places";
import { openStateAt, type OpenState } from "../../../../../../packages/shared/cards/places-hours";
import { scoreText } from "../frame/Score";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(tick);
  }, []);
  return now;
}

export const openStateOf = ({ hours }: Place, timeZone: string | undefined, now: number): OpenState | undefined =>
  hours && timeZone ? openStateAt(hours, timeZone, now) : undefined;

export const clockText = (minute: number): string =>
  new Intl.DateTimeFormat(activeLocale(), { hour: "numeric", ...(minute % 60 ? { minute: "2-digit" } : {}), timeZone: "UTC" }).format(minute * MINUTE_MS);

/** "Closes 9 PM", "Opens 10 AM", or "Opens Sat 10 AM" when that is on a later day. */
export function nextChangeText({ open, next }: OpenState, timeZone: string, now: number): string | undefined {
  if (!next) return undefined;
  const time = clockText(next.minute);
  if (open) return t("cards.places.closes", { time });
  if (next.inDays === 0) return t("cards.places.opens", { time });
  return t("cards.places.opensOn", { day: new Intl.DateTimeFormat(activeLocale(), { weekday: "short", timeZone }).format(now + next.inDays * DAY_MS), time });
}

export function OpenWord({ state }: { state: OpenState }) {
  return <span className={state.open ? "text-success" : "text-danger"}>{t(state.open ? "cards.places.open" : "cards.places.closed")}</span>;
}

const MARKS = [1, 2, 3, 4];

export function PriceMarks({ level }: { level: number }) {
  if (level === 0) return <span>{t("cards.places.free")}</span>;
  return (
    <span role="img" aria-label={t("cards.places.priceLevel", { level })} className="inline-flex items-center align-[-1px] [&>svg+svg]:-ms-0.5">
      {MARKS.map((mark) => (
        <svg key={mark} width={12} height={12} viewBox="0 0 12 12" fill="none" aria-hidden="true" className={cn(mark > level && "opacity-[0.33]")}>
          <path d="M8.5 3.75C8.1 3 7.2 2.6 6 2.6c-1.5 0-2.5.7-2.5 1.7 0 2.5 5.1 1.1 5.1 3.5 0 1-1 1.7-2.6 1.7-1.3 0-2.3-.5-2.7-1.3M6 1.25v9.5" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
        </svg>
      ))}
    </span>
  );
}

export function RatingPill({ place: { rating, photo }, className }: { place: Place; className?: string }) {
  if (!rating || rating.value <= 0) return null;
  return (
    <span role="img" aria-label={t("cards.rating", { score: scoreText(rating.value) })}
      className={cn("absolute bottom-2 start-2 flex h-[22px] items-center gap-[3px] rounded-full px-1.5 text-[13px] leading-[18px]",
        photo ? "border-[0.5px] border-white/[0.12] bg-[#91919133] text-[#fcfcfc] backdrop-blur-[10px]" : "bg-[#ffffff8a] text-[#1c1c1c] backdrop-blur-[12px]", className)}>
      <Star size={10} fill="currentColor" aria-hidden="true" />{scoreText(rating.value)}
    </span>
  );
}
