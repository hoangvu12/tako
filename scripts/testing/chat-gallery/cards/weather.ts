import type { Sky, WeatherCard, WeatherStep } from "../../../../packages/shared/cards/weather";

type Row = [hoursOn: number, sky: Sky, night: 0 | 1, temperature: number, rain: number];

const HOUR_MS = 3_600_000;

const stepsOf = (first: number, rows: Row[]): WeatherStep[] => rows.map(([hoursOn, sky, night, temperature, rain], index) => ({
  at: first + hoursOn * HOUR_MS, hours: rows[index + 1]?.[0] === hoursOn + 1 ? 1 : 6, sky, ...(night ? { night: true as const } : {}), temperature, rain,
}));

const LISBON_STEPS: Row[] = [
  [0, "clear", 1, 10.6, 0], [1, "clear", 1, 10.1, 0], [2, "fog", 0, 9.4, 0], [3, "fog", 0, 8.9, 0],
  [4, "fog", 0, 8.5, 0], [5, "fog", 0, 8.1, 0], [6, "fog", 0, 7.6, 0], [7, "fog", 0, 7.5, 0],
  [8, "fog", 0, 7.6, 0], [9, "fog", 0, 8.2, 0], [10, "fog", 0, 9.7, 0], [11, "fog", 0, 11.8, 0],
  [12, "fair", 0, 13.8, 0], [13, "fair", 0, 15.3, 0], [14, "clear", 0, 16.3, 0], [15, "clear", 0, 16.7, 0],
  [16, "clear", 0, 16.4, 0], [17, "clear", 1, 15.3, 0], [18, "clear", 1, 14.3, 0], [19, "clear", 1, 13.6, 0],
  [20, "clear", 1, 13.2, 0], [21, "clear", 1, 13, 0], [22, "fair", 1, 12.9, 0], [23, "partlyCloudy", 1, 13, 0],
  [24, "partlyCloudy", 1, 13.1, 0], [25, "partlyCloudy", 1, 13.2, 0], [26, "partlyCloudy", 1, 13.4, 0], [27, "partlyCloudy", 1, 13.5, 0],
  [28, "partlyCloudy", 1, 13.7, 0], [29, "partlyCloudy", 1, 13.8, 0], [30, "fair", 1, 13.8, 0], [31, "fair", 1, 13.9, 0],
  [32, "partlyCloudy", 0, 13.9, 0], [33, "cloudy", 0, 14.2, 0], [34, "partlyCloudy", 0, 14.5, 0], [35, "partlyCloudy", 0, 15.3, 0],
  [36, "partlyCloudy", 0, 15.9, 0], [37, "partlyCloudy", 0, 16.2, 0], [38, "fair", 0, 16.1, 0], [39, "partlyCloudy", 0, 15.7, 0],
  [40, "fair", 0, 15, 0], [41, "fair", 1, 14.4, 0], [42, "partlyCloudy", 1, 13.5, 0], [43, "partlyCloudy", 1, 13.1, 0],
  [44, "partlyCloudy", 1, 13, 0], [45, "partlyCloudy", 1, 12.9, 0], [46, "partlyCloudy", 1, 12.8, 0], [47, "fair", 1, 12.6, 0],
  [48, "fair", 1, 12.2, 0], [49, "fair", 1, 12, 0], [50, "partlyCloudy", 1, 11.8, 0], [51, "partlyCloudy", 1, 11.6, 0],
  [52, "partlyCloudy", 1, 11, 0], [53, "fair", 1, 10.8, 0], [54, "partlyCloudy", 1, 10.7, 0], [55, "fair", 1, 10.6, 0],
  [56, "fair", 0, 10.5, 0], [57, "clear", 0, 10.8, 0], [58, "clear", 0, 11.3, 0], [59, "clear", 0, 12.7, 0],
  [60, "fair", 0, 14.1, 0], [66, "partlyCloudy", 1, 14.8, 0], [72, "cloudy", 0, 12.1, 0], [78, "partlyCloudy", 0, 10.2, 0],
  [84, "cloudy", 0, 13.1, 0], [90, "cloudy", 0, 12.8, 0], [96, "cloudy", 0, 11.4, 0], [102, "cloudy", 0, 10.5, 0],
  [108, "partlyCloudy", 0, 15, 0], [114, "partlyCloudy", 1, 14, 0], [120, "fair", 1, 12.4, 0], [126, "cloudy", 0, 12.7, 0],
  [132, "partlyCloudy", 0, 13.7, 0], [138, "fair", 1, 12.7, 0], [144, "partlyCloudy", 1, 11.1, 0], [150, "fair", 0, 10.9, 0],
  [156, "clear", 0, 13.1, 0], [162, "partlyCloudy", 1, 12.2, 0], [168, "partlyCloudy", 1, 10.4, 0], [174, "cloudy", 0, 9.8, 0],
  [180, "cloudy", 0, 15, 0], [186, "cloudy", 0, 14.1, 0.2], [192, "cloudy", 0, 15.1, 0.5], [198, "lightRain", 0, 15.5, 0.9],
  [204, "cloudy", 0, 16.8, 0], [210, "partlyCloudy", 1, 15.7, 0], [216, "partlyCloudy", 1, 15.1, 0], [222, "partlyCloudy", 0, 14.8, 0.1],
];

const LISBON: WeatherCard = {
  kind: "weather", v: 1, sentAt: 1798244400000, place: "Lisbon, Portugal", timeZone: "Europe/Lisbon", daysShown: 3,
  now: { sky: "clear", night: true, temperature: 10.6, feelsLike: 9.9, wind: 7.6, humidity: 89.5 },
  steps: stepsOf(1798243200000, LISBON_STEPS),
  days: [
    { date: "2026-12-26", sky: "fair", low: 7.5, high: 16.7, rain: 0 },
    { date: "2026-12-27", sky: "partlyCloudy", low: 12.6, high: 16.2, rain: 0 },
    { date: "2026-12-28", sky: "partlyCloudy", low: 10.5, high: 15.6, rain: 0 },
    { date: "2026-12-29", sky: "cloudy", low: 9.7, high: 14, rain: 0 },
    { date: "2026-12-30", sky: "partlyCloudy", low: 9.9, high: 15.5, rain: 0 },
    { date: "2026-12-31", sky: "partlyCloudy", low: 11.1, high: 14.4, rain: 0 },
    { date: "2027-01-01", sky: "fair", low: 10.4, high: 14.1, rain: 0 },
    { date: "2027-01-02", sky: "cloudy", low: 9.5, high: 15.1, rain: 0.2 },
    { date: "2027-01-03", sky: "lightRain", low: 15.1, high: 16.8, rain: 1.4 },
  ],
  sun: [{ at: 1798271580000, rise: true }, { at: 1798305660000, rise: false }],
};

const TOKYO_STEPS: Row[] = [
  [0, "cloudy", 0, 5.8, 0], [1, "cloudy", 0, 5.4, 0], [2, "lightRain", 0, 5.2, 0.1], [3, "lightRain", 0, 4.7, 0.3],
  [4, "rain", 0, 4, 0.4], [5, "lightRain", 0, 3.7, 0.4], [6, "lightRain", 0, 3.4, 0.4], [7, "lightRain", 0, 2.8, 0.4],
  [8, "lightRain", 0, 2.5, 0.2], [9, "lightRain", 0, 2.1, 0.1], [10, "cloudy", 0, 2.1, 0], [11, "cloudy", 0, 2.2, 0],
  [12, "cloudy", 0, 1.9, 0], [13, "cloudy", 0, 1.4, 0], [14, "cloudy", 0, 0.9, 0], [15, "partlyCloudy", 1, 0.5, 0],
  [16, "partlyCloudy", 1, 0.1, 0], [17, "fair", 1, -0.3, 0], [18, "fair", 1, -0.7, 0], [19, "partlyCloudy", 1, -0.8, 0],
  [20, "partlyCloudy", 1, -1, 0], [21, "fair", 1, -1.1, 0], [22, "fair", 0, -1.4, 0], [23, "clear", 0, -1, 0],
  [24, "clear", 0, 0.2, 0], [25, "clear", 0, 1.7, 0], [26, "clear", 0, 3.1, 0], [27, "clear", 0, 4, 0],
  [28, "clear", 0, 4.7, 0], [29, "clear", 0, 5.2, 0], [30, "clear", 0, 5.4, 0], [31, "clear", 0, 4.9, 0],
  [32, "clear", 1, 3.6, 0], [33, "clear", 1, 3.1, 0], [34, "clear", 1, 2.6, 0], [35, "clear", 1, 1.9, 0],
  [36, "clear", 1, 1.4, 0], [37, "clear", 1, 0.9, 0], [38, "clear", 1, 0.6, 0], [39, "clear", 1, 0.4, 0],
  [40, "clear", 1, 0, 0], [41, "fair", 1, -0.4, 0], [42, "clear", 1, -0.9, 0], [43, "clear", 1, -1.3, 0],
  [44, "clear", 1, -1.4, 0], [45, "clear", 1, -1.4, 0], [46, "clear", 0, -1.4, 0], [47, "clear", 0, -0.3, 0],
  [48, "clear", 0, 1.6, 0], [49, "clear", 0, 3.7, 0], [50, "clear", 0, 5.3, 0], [51, "clear", 0, 6.5, 0],
  [52, "clear", 0, 7.2, 0], [53, "clear", 0, 7.7, 0], [54, "clear", 0, 7.8, 0], [55, "clear", 0, 6.9, 0],
  [56, "clear", 1, 5.2, 0], [57, "clear", 1, 5, 0], [58, "clear", 1, 5.4, 0], [59, "clear", 1, 5.3, 0],
  [60, "clear", 1, 4.6, 0], [66, "clear", 1, 0.8, 0], [72, "clear", 0, 3.8, 0], [78, "clear", 1, 10.3, 0],
  [84, "clear", 1, 4.8, 0], [90, "clear", 1, 1.5, 0], [96, "clear", 0, 5.1, 0], [102, "clear", 1, 8.5, 0],
  [108, "partlyCloudy", 1, 4.1, 0], [114, "cloudy", 0, 2.5, 0], [120, "cloudy", 0, 2.1, 0.2], [126, "sleet", 0, 3, 2.6],
  [132, "sleet", 0, 1.5, 6.6], [138, "lightRain", 0, 2.4, 2.2], [144, "cloudy", 0, 4.5, 0], [150, "fair", 1, 12.9, 0],
  [156, "fair", 1, 5.5, 0], [162, "fair", 1, 2.3, 0], [168, "clear", 0, 4.8, 0], [174, "clear", 1, 7.9, 0],
  [180, "clear", 1, 3.4, 0], [186, "clear", 1, 2, 0], [192, "clear", 0, 2.9, 0], [198, "fair", 1, 8.7, 0],
  [204, "clear", 1, 3.1, 0], [210, "clear", 1, 0.1, 0], [216, "clear", 0, 2.5, 0], [222, "clear", 1, 9, 0],
];

const TOKYO: WeatherCard = {
  kind: "weather", v: 1, sentAt: 1798244400000, place: "Tokyo, Japan", timeZone: "Asia/Tokyo", daysShown: 3,
  now: { sky: "cloudy", temperature: 5.8, feelsLike: 1.7, wind: 22.7, humidity: 52.8 },
  steps: stepsOf(1798243200000, TOKYO_STEPS),
  days: [
    { date: "2026-12-26", sky: "lightRain", low: 0.9, high: 5.8, rain: 2.3 },
    { date: "2026-12-27", sky: "clear", low: -1.4, high: 5.4, rain: 0 },
    { date: "2026-12-28", sky: "clear", low: -1.4, high: 7.8, rain: 0 },
    { date: "2026-12-29", sky: "clear", low: 0.5, high: 10.4, rain: 0 },
    { date: "2026-12-30", sky: "fair", low: 0.2, high: 9.2, rain: 0 },
    { date: "2026-12-31", sky: "sleet", low: 0.6, high: 3.6, rain: 9.4 },
    { date: "2027-01-01", sky: "partlyCloudy", low: 1.9, high: 14.9, rain: 2.2 },
    { date: "2027-01-02", sky: "clear", low: 2, high: 8.6, rain: 0 },
    { date: "2027-01-03", sky: "clear", low: 0, high: 8.9, rain: 0 },
    { date: "2027-01-04", sky: "clear", low: -1, high: 9, rain: 0 },
  ],
  sun: [{ at: 1798270380000, rise: false }, { at: 1798321740000, rise: true }],
};

export const weather: WeatherCard[] = [
  LISBON,
  { ...LISBON, days: LISBON.days.slice(0, 3) },
  { ...LISBON, daysShown: 7 },
  { ...TOKYO, rain: true },
  { ...TOKYO, place: "Chiyoda City, Tokyo Metropolis, Japan, by the Imperial Palace East Gardens", days: TOKYO.days.slice(0, 1), sun: [] },
];
