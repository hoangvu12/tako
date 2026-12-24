import { screen } from "electron";

import { openPage } from "../screens/window.mjs";

const HEIGHT = 40;
const FROM_TOP = 12;
const bars = new WeakSet();
export const isInUseBar = (win) => bars.has(win);

const names = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export async function showInUseBar({ signal, onStop, onPlaced }) {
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
  screen.on("display-metrics-changed", place);
  win.on("closed", () => {
    screen.off("display-metrics-changed", place);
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
      const text = `${names.format(bots.map(({ name }) => name))} ${bots.length === 1 ? "is" : "are"} using this PC`;
      win.webContents.send("show", { text, colors: bots.map(({ color }) => color) });
    },
    letClicksThrough: (on) => { if (!win.isDestroyed()) win.setIgnoreMouseEvents(on); },
    close: () => { if (!win.isDestroyed()) win.destroy(); },
  };
}
