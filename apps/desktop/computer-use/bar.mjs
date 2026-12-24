import { screen } from "electron";

import { openPage } from "../screens/window.mjs";
import { inUseWords } from "./words.mjs";

const HEIGHT = 40;
const FROM_TOP = 12;
const bars = new WeakSet();
export const isInUseBar = (win) => bars.has(win);

export async function showInUseBar({ signal, language, onStop, onPlaced }) {
  const win = await openPage("../computer-use/bar.html", {
    signal, width: 200, height: HEIGHT, transparent: true, backgroundColor: "#00000000", hasShadow: false, roundedCorners: false,
    focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
  });
  bars.add(win);
  let width = 200;
  const place = () => {
    const { x, y, width: across } = screen.getPrimaryDisplay().workArea;
    const bounds = { x: Math.round(x + (across - width) / 2), y: y + FROM_TOP, width, height: HEIGHT };
    win.setBounds(bounds);
    onPlaced(screen.dipToScreenRect(win, bounds));
  };
  win.setContentProtection(true);
  win.setAlwaysOnTop(true, "screen-saver");
  win.webContents.ipc.on("stop", onStop);
  win.webContents.on("render-process-gone", onStop);
  const displaysChange = ["display-added", "display-removed", "display-metrics-changed"];
  for (const change of displaysChange) screen.on(change, place);
  win.on("closed", () => {
    for (const change of displaysChange) screen.off(change, place);
    onStop();
  });
  win.webContents.ipc.on("size", (_event, next) => {
    width = next;
    place();
    if (!win.isVisible()) win.showInactive();
  });
  return {
    say(bots) {
      if (win.isDestroyed()) return;
      win.webContents.send("show", { ...inUseWords(language(), bots.map(({ name }) => name)), colors: bots.map(({ color }) => color) });
    },
    letClicksThrough: (on) => { if (!win.isDestroyed()) win.setIgnoreMouseEvents(on); },
    close: () => { if (!win.isDestroyed()) win.destroy(); },
  };
}
