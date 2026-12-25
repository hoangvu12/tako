type Unit = "hour" | "minute" | "second";
type Part = { unit: Unit; amount: number };
type Style = { units: Record<Unit, [one: string, many: string]>; gap: string; between: string };

const SECONDS: Record<Unit, number> = { hour: 3_600, minute: 60, second: 1 };
const ORDER: readonly Unit[] = ["hour", "minute", "second"];

const STYLES: Record<string, Style> = {
  en: { units: { hour: ["hr", "hrs"], minute: ["min", "mins"], second: ["sec", "secs"] }, gap: " ", between: ", " },
  de: { units: { hour: ["Std.", "Std."], minute: ["Min.", "Min."], second: ["Sek.", "Sek."] }, gap: " ", between: " " },
  fr: { units: { hour: ["h", "h"], minute: ["min", "min"], second: ["s", "s"] }, gap: " ", between: " " },
  es: { units: { hour: ["h", "h"], minute: ["min", "min"], second: ["s", "s"] }, gap: " ", between: " " },
  ja: { units: { hour: ["時間", "時間"], minute: ["分", "分"], second: ["秒", "秒"] }, gap: "", between: "" },
  ko: { units: { hour: ["시간", "시간"], minute: ["분", "분"], second: ["초", "초"] }, gap: "", between: " " },
  zh: { units: { hour: ["小时", "小时"], minute: ["分", "分"], second: ["秒", "秒"] }, gap: "", between: "" },
  vi: { units: { hour: ["giờ", "giờ"], minute: ["phút", "phút"], second: ["giây", "giây"] }, gap: " ", between: " " },
};

function styleFor(locale: string): Style {
  return STYLES[locale] ?? STYLES[locale.split("-")[0] ?? "en"] ?? STYLES.en!;
}

function partsOf(ms: number): Part[] {
  let left = Math.round(Math.abs(ms) / 1000);
  const parts: Part[] = [];
  for (const unit of ORDER) {
    const amount = Math.floor(left / SECONDS[unit]);
    left -= amount * SECONDS[unit];
    if (amount > 0) parts.push({ unit, amount });
  }
  return parts.length > 0 ? parts : [{ unit: "second", amount: 0 }];
}

function partText({ unit, amount }: Part, style: Style, locale: string): string {
  const [one, many] = style.units[unit];
  const digits = new Intl.NumberFormat(locale).format(amount);
  return `${digits}${style.gap}${amount === 1 ? one : many}`;
}

export function formatElapsed(ms: number, locale = "en"): string {
  const style = styleFor(locale);
  return partsOf(ms).map((part) => partText(part, style, locale)).join(style.between);
}
