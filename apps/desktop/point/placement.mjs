export const SHADOW_ROOM = 41;
const WORK_AREA_INSET = 8;
export const BAR = Object.freeze({ width: 315, homeWidth: 625, widest: 495, height: 54, tallest: 224 });
export const CHAT = Object.freeze({ width: 625, height: 392 });
const BELOW_PICK = 12;
const TAG_AND_GAP = 56.5;
const HOME_TOP = 0.22;

const between = (value, least, most) => Math.max(least, Math.min(value, most));

export function placeBar(workDip, pickDip) {
  const left = workDip.x + WORK_AREA_INSET, right = workDip.x + workDip.width - WORK_AREA_INSET, top = workDip.y + WORK_AREA_INSET, bottom = workDip.y + workDip.height - WORK_AREA_INSET;
  const width = pickDip ? BAR.width : BAR.homeWidth;
  const x = Math.round(between(pickDip ? pickDip.x - 1.5 : workDip.x + (workDip.width - width) / 2, left, right - width));
  const { edge, up } = pickDip ? besidePick(pickDip, top, bottom) : { edge: Math.round(workDip.y + workDip.height * HOME_TOP + SHADOW_ROOM), up: false };
  const smallest = up ? [edge - BAR.height, edge] : [edge, edge + BAR.height];
  const largest = up ? [edge - BAR.tallest, edge] : [edge, edge + BAR.tallest];
  const above = smallest[1] - top, below = bottom - smallest[0];
  const chatUp = up ? above >= CHAT.height || above > below : below < CHAT.height && above > below;
  const chatHeight = Math.min(CHAT.height, Math.floor(chatUp ? above : below));
  const chatX = Math.round(between(x, left, right - CHAT.width));
  const windowX = Math.min(x, chatX) - SHADOW_ROOM;
  const windowTop = Math.min(largest[0], chatUp ? smallest[1] - chatHeight : smallest[0]) - SHADOW_ROOM;
  const windowBottom = Math.max(largest[1], chatUp ? smallest[1] : smallest[0] + chatHeight) + SHADOW_ROOM;
  return {
    window: { x: windowX, y: windowTop, width: Math.max(Math.min(x + BAR.widest, right), chatX + CHAT.width) + SHADOW_ROOM - windowX, height: windowBottom - windowTop },
    bar: { x: x - windowX, right: right - windowX, fixedEdge: edge - windowTop, up },
    chat: { x: chatX - windowX, height: chatHeight, up: chatUp },
  };
}

function besidePick(pickDip, top, bottom) {
  const below = Math.max(top, Math.round(pickDip.y + pickDip.height + BELOW_PICK)), above = Math.round(pickDip.y - TAG_AND_GAP);
  if (below + BAR.tallest <= bottom) return { edge: below, up: false };
  return { edge: above - BAR.tallest >= top ? Math.min(above, bottom) : bottom, up: true };
}

export const contains = (box, point) => point.x >= box.x && point.x < box.x + box.width && point.y >= box.y && point.y < box.y + box.height;
export const isSameBox = (one, other) => one.x === other.x && one.y === other.y && one.width === other.width && one.height === other.height;
