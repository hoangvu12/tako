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
 * both at their largest, so growing never moves or resizes it. The chat grows from the bar's top edge, or from its bottom edge when `chat.up`. All in the display's own (DIP) pixels.
 * @param {{x: number, y: number, width: number, height: number}} work the display's work area
 * @param {{x: number, y: number, width: number, height: number} | null} pick what the bar stands next to; null at home
 */
export function placeBar(work, pick) {
  const left = work.x + EDGE, right = work.x + work.width - EDGE, top = work.y + EDGE, bottom = work.y + work.height - EDGE;
  const width = pick ? BAR.width : BAR.homeWidth;
  const x = Math.round(between(pick ? pick.x - 1.5 : work.x + (work.width - width) / 2, left, right - width));
  const { edge, up } = pick ? besidePick(pick, top, bottom) : { edge: Math.round(work.y + work.height * HOME_TOP + MARGIN), up: false };
  const smallest = up ? [edge - BAR.height, edge] : [edge, edge + BAR.height];
  const largest = up ? [edge - BAR.tallest, edge] : [edge, edge + BAR.tallest];
  const above = smallest[1] - top, below = bottom - smallest[0];
  const chatUp = up ? above >= CHAT.height || above > below : below < CHAT.height && above > below;
  const chatHeight = Math.min(CHAT.height, Math.floor(chatUp ? above : below));
  const chatX = Math.round(between(x, left, right - CHAT.width));
  const windowX = Math.min(x, chatX) - MARGIN;
  const windowTop = Math.min(largest[0], chatUp ? smallest[1] - chatHeight : smallest[0]) - MARGIN;
  const windowBottom = Math.max(largest[1], chatUp ? smallest[1] : smallest[0] + chatHeight) + MARGIN;
  return {
    window: { x: windowX, y: windowTop, width: Math.max(Math.min(x + BAR.widest, right), chatX + CHAT.width) + MARGIN - windowX, height: windowBottom - windowTop },
    /** `y` is the edge that stays put while the bar grows: its bottom when `up`, else its top. */
    bar: { x: x - windowX, right: right - windowX, y: edge - windowTop, up },
    chat: { x: chatX - windowX, height: chatHeight, up: chatUp },
  };
}

function besidePick(pick, top, bottom) {
  const below = Math.max(top, Math.round(pick.y + pick.height + BELOW_PICK)), above = Math.round(pick.y - TAG_AND_GAP);
  if (below + BAR.tallest <= bottom) return { edge: below, up: false };
  return { edge: above - BAR.tallest >= top ? Math.min(above, bottom) : bottom, up: true };
}

export const contains = (box, point) => point.x >= box.x && point.x < box.x + box.width && point.y >= box.y && point.y < box.y + box.height;
export const isSameBox = (one, other) => one.x === other.x && one.y === other.y && one.width === other.width && one.height === other.height;
