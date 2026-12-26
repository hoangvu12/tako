import { screen } from "electron";

import { openPage } from "../screens/window.mjs";
import { FADES_WITHIN_MS } from "./bot-mouse-motion.mjs";

const STAYS_MS = 7_000;
const STACKED_AGAIN_MS = 150;
const STAYS_WITHOUT_ITS_WINDOW_MS = 1_000;

const mice = new WeakSet();
export const isBotMouse = (win) => mice.has(win);

const middleOf = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });

export async function openMouse({ color, signal }) {
  const win = await openPage("../computer-use/mouse.html", {
    signal, focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    transparent: true, backgroundColor: "#00000000", hasShadow: false, roundedCorners: false,
  });
  mice.add(win);
  win.setContentProtection(true);
  win.setIgnoreMouseEvents(true);
  let area = null;
  let actsIn = null;
  let stacking;
  let leaving;

  const leave = () => {
    clearInterval(stacking);
    actsIn = null;
    win.webContents.send("leave");
    leaving = setTimeout(() => win.hide(), FADES_WITHIN_MS);
  };
  const leaveIn = (ms) => {
    clearTimeout(leaving);
    leaving = setTimeout(leave, ms);
  };
  function putRightAboveItsWindow() {
    try { win.moveAbove(`window:${actsIn.window}:0`); } catch {
      clearInterval(stacking);
      if (!actsIn.isCovered) win.moveTop();
      leaveIn(STAYS_WITHOUT_ITS_WINDOW_MS);
    }
  }
  function goToItsDisplay() {
    const { workArea } = screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: actsIn.x, y: actsIn.y }));
    if (JSON.stringify(workArea) !== JSON.stringify(area)) win.setBounds(area = workArea);
  }
  const onPage = (place) => {
    const { x, y } = screen.screenToDipPoint({ x: Math.round(place.x), y: Math.round(place.y) });
    return { x: x - area.x, y: y - area.y };
  };
  win.on("closed", () => {
    clearInterval(stacking);
    clearTimeout(leaving);
  });
  signal.addEventListener("abort", () => win.destroy(), { once: true });

  return {
    point(spot, { phase, name }) {
      actsIn = spot;
      goToItsDisplay();
      if (!win.isVisible()) win.showInactive();
      clearInterval(stacking);
      stacking = setInterval(putRightAboveItsWindow, STACKED_AGAIN_MS);
      leaveIn(STAYS_MS);
      putRightAboveItsWindow();
      win.webContents.send("point", { to: onPage(spot), from: onPage(middleOf(spot.bounds)), phase, name, color });
    },
    windowChanged({ window, isMinimized, corner }) {
      if (actsIn?.window !== window) return;
      if (isMinimized) {
        clearTimeout(leaving);
        return leave();
      }
      const { bounds, x, y } = actsIn;
      actsIn = { ...actsIn, x: x + corner.x - bounds.x, y: y + corner.y - bounds.y, bounds: { ...bounds, ...corner } };
      goToItsDisplay();
      putRightAboveItsWindow();
      win.webContents.send("carry", onPage(actsIn));
    },
  };
}
