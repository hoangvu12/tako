import { useState, type ReactNode } from "react";
import { ChevronDown } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { savedHereIfAllowed } from "@/lib/saved";
import { isoDateIn, type Sky, type WeatherCard, type WeatherDay, type WeatherStep } from "../../../../../../../packages/shared/cards/weather";
import { Box, CardRoot } from "@/components/organisms/found-cards/frame/Shell";
import { Strip } from "@/components/organisms/found-cards/frame/Strip";
import type { CardProps } from "@/components/organisms/found-cards/view";
import { GRAPH, graphShown, hoursAhead, type WeatherLayout } from "./size";
import { SkyPicture, SunPicture } from "./sky";

type Unit = "c" | "f";

const UNIT_SAVED = "tako.weatherUnit";
const CREDIT_PAGE = "https://www.met.no/en";
const HOUR_PITCH = 52;
const WET: Sky[] = ["lightRain", "rain", "heavyRain", "sleet", "snow", "thunder"];
const HAIRLINE = "shadow-[inset_0_0.5px_0_color-mix(in_srgb,var(--color-ink)_10%,transparent)]";
const WARMTH: [celsius: number, colour: string][] = [[0, "#1f87fc"], [8, "#22c3e6"], [14, "#41cb7e"], [21, "#e2b719"], [27, "#fb7c01"], [33, "#ff6161"]];

function unitAtStart(): Unit {
  const saved = savedHereIfAllowed()?.getItem(UNIT_SAVED);
  if (saved === "c" || saved === "f") return saved;
  return new Intl.Locale(navigator.language).region === "US" ? "f" : "c";
}

const measured = (value: number, unit: string, digits: number): string =>
  new Intl.NumberFormat(activeLocale(), { style: "unit", unit, maximumFractionDigits: digits }).format(value);

const degrees = (celsius: number, unit: Unit): string => `${Math.round(unit === "f" ? celsius * 1.8 + 32 : celsius)}°`;
const speed = (kmh: number, unit: Unit): string => unit === "f" ? measured(kmh / 1.609344, "mile-per-hour", 0) : measured(kmh, "kilometer-per-hour", 0);
const amount = (mm: number, unit: Unit): string => unit === "f" ? measured(mm / 25.4, "inch", 2) : measured(mm, "millimeter", mm > 0 && mm < 1 ? 1 : 0);

const skyWords = (): Record<Sky, string> => ({
  clear: t("cards.weather.sky.clear"), fair: t("cards.weather.sky.fair"), partlyCloudy: t("cards.weather.sky.partlyCloudy"), cloudy: t("cards.weather.sky.cloudy"),
  fog: t("cards.weather.sky.fog"), lightRain: t("cards.weather.sky.lightRain"), rain: t("cards.weather.sky.rain"), heavyRain: t("cards.weather.sky.heavyRain"),
  sleet: t("cards.weather.sky.sleet"), snow: t("cards.weather.sky.snow"), thunder: t("cards.weather.sky.thunder"),
});

const clock = (timeZone: string, minutes: boolean) => new Intl.DateTimeFormat(activeLocale(), { timeZone, hour: "numeric", ...(minutes ? { minute: "2-digit" } : {}) });
const weekdayOf = (date: string, width: "short" | "long"): string => new Intl.DateTimeFormat(activeLocale(), { weekday: width, timeZone: "UTC" }).format(Date.parse(date));

function updatedText(at: number): string {
  const sameDay = new Date(at).toDateString() === new Date().toDateString();
  return new Date(at).toLocaleString(activeLocale(), sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" });
}

function UnitSwitch({ unit, pick }: { unit: Unit; pick(unit: Unit): void }) {
  const unitButton = (one: Unit, mark: string, name: string) => (
    <button type="button" role="radio" aria-checked={unit === one} aria-label={name} onClick={() => pick(one)}
      className={cn("h-[22px] min-w-8 cursor-pointer rounded-full px-2 text-[12px] leading-4 outline-none transition-colors duration-[120ms] touch:relative touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5",
        unit === one ? "bg-card shadow-[0_1px_3px_rgb(0_0_0/0.12)] [@container_style(--code-color-scheme:dark)]:bg-ink/[0.16]" : "text-ink-secondary")}>
      {mark}
    </button>
  );
  return (
    <div role="radiogroup" aria-label={t("cards.weather.unit")} className="flex shrink-0 rounded-full bg-ink/[0.08] p-0.5">
      {unitButton("f", "°F", t("cards.weather.fahrenheit"))}{unitButton("c", "°C", t("cards.weather.celsius"))}
    </div>
  );
}

function Block({ heading, sidePadding, children }: { heading: string; sidePadding: number; children: ReactNode }) {
  return (
    <section style={{ paddingInline: sidePadding }} className={cn("flex flex-col gap-1.5 py-2", HAIRLINE)}>
      <h4 className="truncate text-[12px] font-medium leading-4 text-ink-tertiary">{heading}</h4>
      {children}
    </section>
  );
}

function niceTop(most: number): number {
  const power = 10 ** Math.floor(Math.log10(most));
  return power * [1, 2, 5, 10].find((times) => times * power >= most)!;
}

function RainGraph({ card, unit, width }: { card: WeatherCard; unit: Unit; width: number }) {
  const hours = hoursAhead(card);
  const inUnit = (mm: number) => unit === "f" ? mm / 25.4 : mm;
  const top = niceTop(Math.max(inUnit(1), ...hours.map(({ rain }) => inUnit(rain))));
  const x = (index: number) => index / (hours.length - 1) * width;
  const y = (mm: number) => GRAPH.plot - inUnit(mm) / top * GRAPH.plot;
  const line = hours.map(({ rain }, index) => `${x(index)},${y(rain)}`).join(" ");
  const hour = clock(card.timeZone, false);
  const hourIn = new Intl.DateTimeFormat("en", { timeZone: card.timeZone, hour: "numeric", hourCycle: "h23" });
  const marks = hours.flatMap(({ at }, index) => index === 0 || (Number(hourIn.format(at)) % 6 === 0 && index > 2) ? [{ index, label: index === 0 ? t("cards.weather.now") : hour.format(at) }] : []);
  const levels = [1, 0.5, 0];
  const total = amount(hours.reduce((sum, { rain }) => sum + rain, 0), unit);
  return (
    <div role="img" aria-label={t("cards.weather.rainAmount", { amount: total })} className="relative mt-2 text-[11px] leading-4 text-ink-tertiary" style={{ height: GRAPH.plot + 20 }}>
      <svg width={width} height={GRAPH.plot} viewBox={`0 0 ${width} ${GRAPH.plot}`} fill="none" aria-hidden="true" className="absolute start-0 top-0 overflow-visible text-accent-text">
        <defs><linearGradient id="rain-under" x1="0" y1="0" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity={0.28} /><stop offset="1" stopColor="currentColor" stopOpacity={0} /></linearGradient></defs>
        {levels.map((level) => <path key={level} d={`M0 ${GRAPH.plot * (1 - level)}h${width}`} stroke="var(--color-ink)" strokeOpacity={0.1} strokeWidth={0.5} />)}
        {marks.map(({ index }) => <path key={index} d={`M${x(index)} 0v${GRAPH.plot + 20}`} stroke="var(--color-ink)" strokeOpacity={0.14} strokeWidth={0.5} strokeDasharray="2 2" />)}
        <polygon points={`0,${GRAPH.plot} ${line} ${width},${GRAPH.plot}`} fill="url(#rain-under)" />
        <polyline points={line} stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={0} cy={y(hours[0]!.rain)} r={4} fill="currentColor" stroke="var(--color-card)" strokeWidth={2} />
      </svg>
      {marks.map(({ index, label }) => <span key={index} style={{ insetInlineStart: x(index) + 4, top: GRAPH.plot + 4 }} className="absolute whitespace-nowrap">{label}</span>)}
      {levels.map((level) => <span key={level} style={{ insetInlineStart: width + 8, top: GRAPH.plot * (1 - level) - 8 }} className="absolute whitespace-nowrap tabular-nums">{amount(unit === "f" ? top * level * 25.4 : top * level, unit)}</span>)}
    </div>
  );
}

function HourCell({ first, label, strong, picture, children }: { first: boolean; label: string; strong?: boolean; picture: ReactNode; children: ReactNode }) {
  return (
    <li className={cn("group/hour -me-2 flex h-[74px] min-w-12 shrink-0 flex-col justify-between whitespace-nowrap last:me-0", first ? "items-start" : "items-center")}>
      <span className={cn("text-[12px] leading-4 text-ink-secondary", strong && "font-medium")}>{label}</span>
      {picture}
      <span className="text-[13px] leading-[18px] tabular-nums">{children}</span>
    </li>
  );
}

function Hours({ card, steps, fromNow, unit, width }: { card: WeatherCard; steps: WeatherStep[]; fromNow: boolean; unit: Unit; width: number }) {
  const hour = clock(card.timeZone, false);
  const minute = clock(card.timeZone, true);
  const cells = [...steps.map((step) => ({ at: step.at, step })), ...(fromNow ? card.sun.map((sun) => ({ at: sun.at, sun })) : [])].toSorted((a, b) => a.at - b.at);
  return (
    <Strip label={t("cards.weather.hourly")} arrows="compact" arrowCentreY={37} scrollStep={Math.max(HOUR_PITCH, Math.floor(width * 0.8 / HOUR_PITCH) * HOUR_PITCH)} fade={{ clear: 0, solid: 0 }}>
      {cells.map((cell, index) => "sun" in cell
        ? <HourCell key={`sun ${cell.at}`} first={false} label={minute.format(cell.at)} picture={<SunPicture rise={cell.sun.rise} size={24} />}>{t(cell.sun.rise ? "cards.weather.sunrise" : "cards.weather.sunset")}</HourCell>
        : (
          <HourCell key={cell.at} first={index === 0} strong={fromNow && index === 0} label={fromNow && index === 0 ? t("cards.weather.now") : hour.format(cell.at)} picture={<SkyPicture sky={cell.step.sky} night={cell.step.night} size={24} />}>
            {cell.step.rain > 0
              ? <><span className="group-hover/hour:hidden">{degrees(cell.step.temperature, unit)}</span><span className="hidden text-accent-text group-hover/hour:inline">{amount(cell.step.rain, unit)}</span></>
              : degrees(cell.step.temperature, unit)}
          </HourCell>
        ))}
    </Strip>
  );
}

function warmthAcross(low: number, high: number): string {
  if (high - low < 0.5) return WARMTH.findLast(([celsius]) => celsius <= low)?.[1] ?? WARMTH[0]![1];
  return `linear-gradient(to right, ${WARMTH.map(([celsius, colour]) => `${colour} ${(celsius - low) / (high - low) * 100}%`).join(", ")})`;
}

function DayRow({ day, first, picked, rainShown, span, unit, onPick }: { day: WeatherDay; first: boolean; picked: boolean; rainShown: boolean; span: { low: number; high: number }; unit: Unit; onPick(): void }) {
  const across = Math.max(span.high - span.low, 1);
  return (
    <button type="button" aria-pressed={picked} onClick={onPick}
      className={cn("col-span-5 grid h-10 cursor-pointer grid-cols-subgrid items-center rounded-[8px] text-start text-[13px] leading-[18px] outline-none transition-colors duration-[120ms] hover:bg-ink/[0.06] touch:relative touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-px", picked && "bg-ink/[0.08] hover:bg-ink/[0.08]")}>
      <span className="truncate ps-2 font-medium">{first ? t("cards.weather.today") : weekdayOf(day.date, "short")}</span>
      <span className="flex flex-col items-center">
        <SkyPicture sky={day.sky} size={20} />
        {rainShown && <span className="whitespace-nowrap text-[11px] leading-3 text-accent-text">{amount(day.rain, unit)}</span>}
      </span>
      <span className="text-end tabular-nums text-ink-tertiary">{degrees(day.low, unit)}</span>
      <span className="relative h-1 rounded-full bg-ink/[0.08]">
        <span className="absolute inset-y-0 rounded-full" style={{ insetInlineStart: `${(day.low - span.low) / across * 100}%`, width: `${Math.max((day.high - day.low) / across * 100, 4)}%`, background: warmthAcross(day.low, day.high) }} />
      </span>
      <span className="pe-2 text-end tabular-nums">{degrees(day.high, unit)}</span>
    </button>
  );
}

export function Card({ card, layout: { width, sidePadding, tight }, unfold }: CardProps<"weather", WeatherLayout>) {
  const [unit, setUnit] = useState(unitAtStart);
  const [pickedDate, setPickedDate] = useState<string>();
  const [every, setEvery] = useState(false);
  const { place, timeZone, now, days, steps, sentAt, daysShown } = card;
  const today = days[0];
  const picked = days.find(({ date }, index) => index > 0 && date === pickedDate);
  const pickedAt = picked ? days.indexOf(picked) : 0;
  const rows = days.slice(0, every ? days.length : Math.max(daysShown, pickedAt + 1));
  const span = { low: Math.min(...days.map(({ low }) => low)), high: Math.max(...days.map(({ high }) => high)) };
  const inner = width - 2 * sidePadding;
  const words = skyWords();
  const highLow = (day: WeatherDay) => t("cards.weather.highLow", { high: degrees(day.high, unit), low: degrees(day.low, unit) });
  const pickUnit = (one: Unit) => {
    setUnit(one);
    savedHereIfAllowed()?.setItem(UNIT_SAVED, one);
  };
  const showAll = (all: boolean) => {
    if (all) unfold();
    setEvery(all);
  };
  const headline = picked
    ? { sky: picked.sky, night: false, big: picked.high, lines: [`${weekdayOf(picked.date, "long")} · ${highLow(picked)}`, t("cards.weather.rainAmount", { amount: amount(picked.rain, unit) })] }
    : {
      sky: now.sky, night: now.night, big: now.temperature,
      lines: [
        [now.feelsLike !== undefined && t("cards.weather.feelsLike", { temperature: degrees(now.feelsLike, unit) }), today && highLow(today)].filter(Boolean).join(" · "),
        card.rain && today
          ? t("cards.weather.rainAmount", { amount: amount(today.rain, unit) })
          : `${t("cards.weather.wind", { speed: speed(now.wind, unit) })} · ${t("cards.weather.humidity", { percent: new Intl.NumberFormat(activeLocale(), { style: "percent" }).format(Math.round(now.humidity) / 100) })}`,
      ],
    };
  return (
    <CardRoot kind="weather">
      <Box>
        <div style={{ paddingInline: sidePadding }} className="flex flex-col gap-2 pb-2 pt-3">
          <div className="flex h-[26px] items-center justify-between gap-3">
            <h3 dir="auto" title={place} className="truncate text-[13px] font-semibold leading-[18px]">{place}</h3>
            <UnitSwitch unit={unit} pick={pickUnit} />
          </div>
          <div className="flex h-[52px] min-w-0 items-center gap-3">
            <SkyPicture sky={headline.sky} night={headline.night} size={44} />
            <span className="text-[40px] font-medium leading-[44px] tabular-nums">{degrees(headline.big, unit)}</span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-medium leading-[18px]">{words[headline.sky]}</span>
              {headline.lines.filter(Boolean).map((line) => <span key={line} className="truncate text-[12px] leading-4 text-ink-secondary">{line}</span>)}
            </div>
          </div>
        </div>
        {graphShown(card) && <Block heading={t("cards.weather.rain")} sidePadding={sidePadding}><RainGraph card={card} unit={unit} width={inner - 8 - GRAPH.scale} /></Block>}
        <Block heading={picked ? weekdayOf(picked.date, "long") : t("cards.weather.hourly")} sidePadding={sidePadding}>
          <Hours card={card} unit={unit} width={inner} fromNow={!picked} steps={picked ? steps.filter(({ at }) => isoDateIn(timeZone, at) === picked.date) : hoursAhead(card)} />
        </Block>
        <Block heading={t("cards.weather.daily")} sidePadding={sidePadding}>
          <div className={cn("-mx-2 grid gap-y-0.5", tight
            ? "grid-cols-[minmax(0,max-content)_minmax(20px,max-content)_32px_minmax(0,1fr)_40px] gap-x-1.5"
            : "grid-cols-[72px_minmax(40px,max-content)_40px_minmax(48px,1fr)_48px] gap-x-2")}>
            {rows.map((day, index) => (
              <DayRow key={day.date} day={day} first={index === 0} unit={unit} span={span} picked={index === pickedAt}
                rainShown={card.rain === true || (WET.includes(day.sky) && day.rain >= 0.5)} onPick={() => setPickedDate(index === pickedAt ? undefined : day.date)} />
            ))}
          </div>
          {days.length > daysShown && (
            <button type="button" aria-expanded={every} onClick={() => showAll(!every)}
              className="-ms-2 flex h-7 cursor-pointer items-center gap-1 self-start rounded-full px-2 text-[12px] font-medium leading-4 text-ink-secondary outline-none transition-colors duration-[120ms] hover:bg-ink/[0.06] touch:relative touch:after:absolute touch:after:inset-x-0 touch:after:-top-[5px] touch:after:-bottom-[11px]">
              {t(every ? "cards.fold" : "cards.unfold")}<ChevronDown size={14} aria-hidden="true" className={cn(every && "rotate-180")} />
            </button>
          )}
        </Block>
        <div style={{ paddingInline: sidePadding }} className={cn("flex h-10 items-center justify-between gap-3 text-[12px] leading-4", HAIRLINE)}>
          <button type="button" onClick={() => void openExternalLink(CREDIT_PAGE)} className="cursor-pointer truncate rounded-[4px] text-ink-secondary underline-offset-2 outline-none hover:underline touch:relative touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-2">{t("cards.weather.credit")}</button>
          <span className="shrink-0 text-ink-tertiary">{t("cards.weather.updated", { time: updatedText(sentAt) })}</span>
        </div>
      </Box>
    </CardRoot>
  );
}

export function Detail() {
  return null;
}
