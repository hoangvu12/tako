import { CardRefusal, type CardBase, type CardShape } from "./card.ts";
import { needed, readFields, readNumber, readText, withoutUndefined } from "./read.ts";

const SKIES = ["clear", "fair", "partlyCloudy", "cloudy", "fog", "lightRain", "rain", "heavyRain", "sleet", "snow", "thunder"] as const;
export type Sky = (typeof SKIES)[number];

/** One stretch of the forecast, an hour long near now and six hours long further out. */
export interface WeatherStep {
  /** Milliseconds since 1970. */
  at: number;
  hours: 1 | 6;
  sky: Sky;
  night?: true;
  /** °C at its start. */
  temperature: number;
  /** Millimetres over the whole stretch. */
  rain: number;
}

export interface WeatherDay {
  /** YYYY-MM-DD in the card's time zone. */
  date: string;
  sky: Sky;
  /** °C. */
  low: number;
  /** °C. */
  high: number;
  /** Millimetres. */
  rain: number;
}

export interface WeatherCard extends CardBase<"weather"> {
  /** The name and country the place search found; the bot's words where it gave no name. */
  place: string;
  /** The bot's words for the place, where they differ from `place`. */
  askedFor?: string;
  /** The IANA zone every time on the card is shown in. */
  timeZone: string;
  /** How many day rows show before "Show more". */
  daysShown: number;
  /** Adds the graph of rain by the hour and the amount under each day. */
  rain?: true;
  now: {
    sky: Sky;
    night?: true;
    /** °C. */
    temperature: number;
    /** °C. */
    feelsLike?: number;
    /** km/h. */
    wind: number;
    /** 0 to 100. */
    humidity: number;
  };
  /** From now on, oldest first. */
  steps: WeatherStep[];
  /** Today first. */
  days: WeatherDay[];
  /** Sunrises and sunsets of the coming day, oldest first. */
  sun: { at: number; rise: boolean }[];
}

export interface WeatherAsked {
  place: string;
  timeZone: string;
  daysShown: number;
  rain?: true;
  sentAt: number;
}

export const MOST_DAYS = 10;
const DAYS_SHOWN = 3;

const SKY_WORDS: Record<Sky, string> = {
  clear: "clear", fair: "mostly clear", partlyCloudy: "partly cloudy", cloudy: "cloudy", fog: "fog", lightRain: "light rain",
  rain: "rain", heavyRain: "heavy rain", sleet: "sleet", snow: "snow", thunder: "thunderstorm",
};

export const isoDateIn = (timeZone: string, at: number): string => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

function readTimeZone(value: unknown): string {
  const zone = needed(readText(value, "time_zone", 64), "time_zone");
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    throw new CardRefusal('time_zone: must be an IANA zone like "Europe/Lisbon".');
  }
}

const degrees = (celsius: number): string => `${Math.round(celsius)}°C`;

export const weather: CardShape<WeatherCard, WeatherAsked> = {
  fieldsHelp: `weather takes fields {place, time_zone, days?, rain?}. The app gets the forecast itself, so give no numbers. place: the town with its region or country, like "Lisbon, Portugal". time_zone: the IANA zone of that place, like "Europe/Lisbon". days: how many days show before "Show more", 1 to ${MOST_DAYS}, ${DAYS_SHOWN} if left out. rain: true to add the rain by the hour, for a question about rain.`,
  parse(value, now) {
    const fields = readFields(value, ["place", "time_zone", "days", "rain"], "fields");
    if (fields.rain !== undefined && fields.rain !== null && typeof fields.rain !== "boolean") throw new CardRefusal("rain: must be true or false.");
    return withoutUndefined({
      place: needed(readText(fields.place, "place", 120), "place"),
      timeZone: readTimeZone(fields.time_zone),
      daysShown: readNumber(fields.days, "days", { min: 1, max: MOST_DAYS, whole: true }) ?? DAYS_SHOWN,
      rain: fields.rain === true ? true as const : undefined,
      sentAt: now,
    });
  },
  text({ place, askedFor, now, days }) {
    const weekday = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" });
    const lines = days.map(({ date, sky, low, high, rain }, index) =>
      `- ${index === 0 ? "Today" : weekday.format(Date.parse(date))}: ${SKY_WORDS[sky]}, ${degrees(low)} to ${degrees(high)}${rain >= 0.5 ? `, ${Math.round(rain)} mm` : ""}`);
    return [`${place}${askedFor ? ` (asked for "${askedFor}")` : ""}: ${degrees(now.temperature)}, ${SKY_WORDS[now.sky]}.`, ...lines, "Data from MET Norway."].join("\n");
  },
};
