import { SIDEBAR_MIN_WIDTH } from "./sidebar-preferences";

const CHAT_MIN_WIDTH = 300;
const SIDE_MIN_WIDTH = 360;

export const ALL_COLUMNS_FIT = `(min-width: ${SIDEBAR_MIN_WIDTH + CHAT_MIN_WIDTH + SIDE_MIN_WIDTH}px)`;

export const sideWidth = (dragged: number | null): string =>
  `clamp(${SIDE_MIN_WIDTH}px, ${dragged === null ? "50%" : `${dragged}px`}, calc(100% - ${CHAT_MIN_WIDTH}px))`;

export const minWidthBesideSidebar = (sideOpen: boolean): number => CHAT_MIN_WIDTH + (sideOpen ? SIDE_MIN_WIDTH : 0);
