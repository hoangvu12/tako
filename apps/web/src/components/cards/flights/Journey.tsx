import { CircleCheck, Info, Plane } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { siteIconUrl } from "@/lib/site-icon";
import { useState } from "react";
import type { Airport, FlightOffer, Segment } from "../../../../../../packages/shared/cards/flights";
import { asShownTime } from "../../../../../../packages/shared/cards/travel";
import { siteOf } from "../frame/SiteLine";
import { clockTime, weekDay } from "../travel/when";

export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("cards.flights.minutes", { minutes: rest });
  return rest === 0 ? t("cards.flights.hours", { hours }) : t("cards.flights.hoursMinutes", { hours, minutes: rest });
}

export const stopsText = (stops: number): string => stops === 0 ? t("cards.flights.nonstop") : stops === 1 ? t("cards.flights.stops.one") : t("cards.flights.stops", { count: stops });

export const daysLater = (from: string, to: string): number => Math.round((asShownTime(to.slice(0, 10)) - asShownTime(from.slice(0, 10))) / 86_400_000);

export function AirlineMark({ offer, size, className }: { offer: FlightOffer; size: 32 | 40; className?: string }) {
  const [failed, setFailed] = useState(false);
  const icon = offer.airlineUrl ? siteIconUrl(siteOf(offer.airlineUrl)) : null;
  return (
    <span style={{ width: size, height: size }} className={cn("flex shrink-0 items-center justify-center overflow-hidden bg-ink/[0.08] shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]", size === 40 ? "rounded-[6px]" : "rounded-[8px]", className)}>
      {icon && !failed
        ? <img src={icon} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} className="size-full bg-white object-cover" />
        : <Plane size={size / 2} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}

function Stop({ at, airport, filled }: { at: string; airport: Airport; filled: boolean }) {
  return (
    <p className="relative text-[14px] leading-5">
      <span aria-hidden="true" className={cn("absolute -start-7 top-1 size-3 rounded-full border-[1.5px] border-ink-tertiary", filled ? "bg-ink-tertiary" : "bg-card")} />
      <span className="font-medium tabular-nums">{clockTime(at)} · <span dir="auto">{airport.code}</span></span>{airport.name && <span dir="auto" className="text-ink-secondary"> {airport.name}</span>}
    </p>
  );
}

function Flight({ segment }: { segment: Segment }) {
  const facts = [segment.aircraft, segment.flight].filter(Boolean).join(" · ");
  return (
    <>
      <div className="relative flex flex-col gap-3 before:absolute before:-start-[22.75px] before:bottom-3 before:top-3 before:w-[1.5px] before:bg-ink-tertiary/60">
        <Stop at={segment.depart} airport={segment.from} filled={false} />
        {segment.minutes !== undefined && <p className="text-[13px] leading-[18px] text-ink-secondary">{durationText(segment.minutes)}</p>}
        <Stop at={segment.arrive} airport={segment.to} filled />
      </div>
      {facts && <p dir="auto" className="text-[13px] leading-[18px] text-ink-secondary">{facts}</p>}
    </>
  );
}

const waitMinutes = (before: Segment, after: Segment): number => Math.round((asShownTime(after.depart) - asShownTime(before.arrive)) / 60_000);

export function Journey({ offer, heading }: { offer: FlightOffer; heading: string }) {
  const { segments, bags, changes, refunds } = offer;
  const terms: [string, string | undefined, boolean][] = [
    [t("cards.flights.bags"), bags, true],
    [t("cards.flights.changes"), changes, false],
    [t("cards.flights.refunds"), refunds, false],
  ];
  const known = terms.filter((term): term is [string, string, boolean] => term[1] !== undefined);
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h4 className="text-[14px] font-medium leading-5">{heading} · {weekDay(segments[0]!.depart)}</h4>
        <div className="flex flex-col gap-3 ps-7">
          {segments.map((segment, index) => (
            <div key={segment.depart} className="contents">
              {index > 0 && segments[index - 1]!.to.code === segment.from.code && (
                <p className="text-[13px] leading-[18px] text-ink-secondary">{t("cards.flights.layover", { time: durationText(waitMinutes(segments[index - 1]!, segment)), airport: segment.from.code })}</p>
              )}
              <Flight segment={segment} />
            </div>
          ))}
        </div>
      </section>
      {known.length > 0 && (
        <dl className="flex flex-col gap-2 text-[13px] leading-[18px]">
          {known.map(([label, value, included]) => (
            <div key={label} className="flex min-w-0 items-start justify-between gap-4">
              <dt className="shrink-0">{label}</dt>
              <dd dir="auto" className={cn("flex min-w-0 items-center gap-2 text-end", !included && "text-ink-secondary")}>
                {included ? <CircleCheck size={14} aria-hidden="true" className="shrink-0 text-success" /> : <Info size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />}
                <span className="min-w-0 break-words">{value}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
