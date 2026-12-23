/** Room around the bar for its shadow. */
export const MARGIN = 41;
/** How near the bar comes to the edge of the work area. */
const EDGE = 8;
export const BAR = Object.freeze({ width: 315, homeWidth: 625, widest: 495, height: 54, tallest: 224 });
export const CHAT = Object.freeze({ width: 625, height: 392 });
const BELOW_PICK = 12;
const TAG_AND_GAP = 56.5;
const HOME_TOP = 0.22;

const between = (value, least, most) => Math.max(least, Math.min(value, most));

/**
 * Where the bar's window goes, and where in it the bar and the chat it grows into are drawn. The window has room for
 * both at their largest, so growing never moves or resizes it. All in the display's own (DIP) pixels.
 * @param {{x: number, y: number, width: number, height: number}} work the display's work area
 * @param {{x: number, y: number, width: number, height: number} | null} pick what the bar stands next to; null at home
 */
export function placeBar(work, pick) {
  const left = work.x + EDGE, right = work.x + work.width - EDGE, top = work.y + EDGE, bottom = work.y + work.height - EDGE;
  const width = pick ? BAR.width : BAR.homeWidth;
  const x = Math.round(between(pick ? pick.x - 1.5 : work.x + (work.width - width) / 2, left, right - width));
  const y = Math.round(pick ? besidePick(pick, top, bottom) : work.y + work.height * HOME_TOP + MARGIN);
  const isAbovePick = Boolean(pick) && y < pick.y;
  const barUp = isAbovePick || y + BAR.tallest > bottom;
  const roomBelow = bottom - y, roomAbove = y + BAR.height - top;
  const chatUp = roomBelow < CHAT.height && roomAbove > roomBelow;
  const chatHeight = Math.min(CHAT.height, Math.floor(chatUp ? roomAbove : roomBelow));
  const chatX = Math.round(between(x, left, right - CHAT.width));
  const highest = Math.min(barUp ? y + BAR.height - BAR.tallest : y, chatUp ? y + BAR.height - chatHeight : y);
  const lowest = Math.max(barUp ? y + BAR.height : y + BAR.tallest, chatUp ? y + BAR.height : y + chatHeight);
  const window = {
    x: Math.min(x, chatX) - MARGIN, y: highest - MARGIN,
    width: Math.max(Math.min(x + BAR.widest, right), chatX + CHAT.width) - Math.min(x, chatX) + 2 * MARGIN,
    height: lowest - highest + 2 * MARGIN,
  };
  return {
    window,
    /** `y` is the edge that stays put while the bar or the chat grows: its top, or its bottom when `up`. */
    bar: { x: x - window.x, right: right - window.x, y: (barUp ? y + BAR.height : y) - window.y, up: barUp },
    chat: { x: chatX - window.x, up: chatUp, height: chatHeight },
  };
}

function besidePick(pick, top, bottom) {
  const below = pick.y + pick.height + BELOW_PICK, above = pick.y - TAG_AND_GAP - BAR.height;
  if (below + BAR.height <= bottom) return Math.max(below, top);
  return above >= top ? above : bottom - BAR.height;
}

export const contains = (box, point) => point.x >= box.x && point.x < box.x + box.width && point.y >= box.y && point.y < box.y + box.height;
export const isSameBox = (one, other) => one.x === other.x && one.y === other.y && one.width === other.width && one.height === other.height;
