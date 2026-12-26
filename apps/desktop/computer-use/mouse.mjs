import { screen } from "electron";

import { openPage } from "../screens/window.mjs";

const STAYS_MS = 7_000;
const FADES_WITHIN_MS = 200;
const STACKED_AGAIN_MS = 150;
const STAYS_WITHOUT_ITS_WINDOW_MS = 1_000;

const mice = new WeakSet();
export const isBotMouse = (win) => mice.has(win);

export async function openMouse({ bot, signal }) {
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
  win.on("closed", () => {
    clearInterval(stacking);
    clearTimeout(leaving);
  });
  signal.addEventListener("abort", () => win.destroy(), { once: true });

  return {
    point(spot, phase) {
      const at = screen.screenToDipPoint({ x: spot.x, y: spot.y });
      const { workArea } = screen.getDisplayNearestPoint(at);
      if (JSON.stringify(workArea) !== JSON.stringify(area)) win.setBounds(area = workArea);
      if (!win.isVisible()) win.showInactive();
      actsIn = spot;
      clearInterval(stacking);
      stacking = setInterval(putRightAboveItsWindow, STACKED_AGAIN_MS);
      leaveIn(STAYS_MS);
      putRightAboveItsWindow();
      win.webContents.send("point", { x: at.x - workArea.x, y: at.y - workArea.y, phase, name: bot.name, color: bot.color });
    },
  };
}
