import type { WeatherCard, WeatherStep } from "../../../../../../packages/shared/cards/weather";
import { ordinaryWidth } from "../frame/layout";
import type { CardLayout, CardSize } from "../view";

export interface WeatherLayout extends CardLayout {
  /** Left and right of every block. */
  side: number;
  tight: boolean;
}

const WIDEST = 560;
const WHOLE_ROOM_UNDER = 480;
const TIGHT_UNDER = 304;
const TOP = 106;
const HOURS = 112;
const FOOT = 40;
export const GRAPH = { block: 186, plot: 120, scale: 44 };
const DAYS = { around: 38, row: 40, gap: 2, more: 34 };
const GRAPH_HOURS = 24;

export const hoursAhead = ({ steps, sentAt }: WeatherCard): WeatherStep[] =>
  steps.filter(({ at, hours }) => hours === 1 && at < sentAt + GRAPH_HOURS * 3_600_000).slice(0, GRAPH_HOURS);

export const graphShown = (card: WeatherCard): boolean => card.rain === true && hoursAhead(card).length > 1;

export const daysHeight = (rows: number, withMore: boolean): number => DAYS.around + rows * DAYS.row + (rows - 1) * DAYS.gap + (withMore ? DAYS.more : 0);

export const size: CardSize<"weather", WeatherLayout> = (card, room) => {
  const width = Math.min(WIDEST, room < WHOLE_ROOM_UNDER ? room : ordinaryWidth(room));
  const tight = width < TIGHT_UNDER;
  const rows = Math.min(card.daysShown, card.days.length);
  return { width, side: tight ? 12 : 20, tight, height: TOP + (graphShown(card) ? GRAPH.block : 0) + HOURS + daysHeight(rows, card.days.length > rows) + FOOT };
};
