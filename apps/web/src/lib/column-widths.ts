import type { SideSize } from "@/state/right-side";
import { SIDEBAR_MIN_WIDTH } from "./sidebar-preferences";

const CHAT_MIN_WIDTH = 300;
const SIDE_MIN_WIDTH: Record<SideSize, number> = { narrow: 320, wide: 360 };
const UNTIL_DRAGGED: Record<SideSize, string> = { narrow: "320px", wide: "50%" };

/** The narrowest window that holds the sidebar, the chat and the right side. */
export const fitsAll = (size: SideSize): string => `(min-width: ${SIDEBAR_MIN_WIDTH + CHAT_MIN_WIDTH + SIDE_MIN_WIDTH[size]}px)`;

/** The room the chat and the side share is 100%. */
export const sideWidth = (size: SideSize, dragged: number | null): string =>
  `clamp(${SIDE_MIN_WIDTH[size]}px, ${dragged === null ? UNTIL_DRAGGED[size] : `${dragged}px`}, calc(100% - ${CHAT_MIN_WIDTH}px))`;

/** What the chat and the side keep while the sidebar gives way. */
export const chatRoom = (size: SideSize | null): number => CHAT_MIN_WIDTH + (size ? SIDE_MIN_WIDTH[size] : 0);
