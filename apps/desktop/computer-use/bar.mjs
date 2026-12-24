import { screen } from "electron";

import { openBar } from "../screens/bar-window.mjs";
import { inUseWords } from "./words.mjs";

const bars = new WeakSet();
export const isInUseBar = (win) => bars.has(win);

export async function showInUseBar({ language, ...options }) {
  const { win, show, letClicksThrough, close } = await openBar("../computer-use/bar.html", {
    display: () => screen.getPrimaryDisplay(), transparent: true, backgroundColor: "#00000000", hasShadow: false, roundedCorners: false, ...options,
  });
  bars.add(win);
  return {
    say: (bots) => show({ ...inUseWords(language(), bots.map(({ name }) => name)), colors: bots.map(({ color }) => color) }),
    letClicksThrough,
    close,
  };
}
