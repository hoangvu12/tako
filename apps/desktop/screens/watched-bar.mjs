import { screen } from "electron";

import { openPage } from "./window.mjs";

const HEIGHT = 40;
const FROM_TOP = 12;

/** The bar on the watched screen. It is left out of every capture. */
export async function showWatchedBar({ displayId, onStop }) {
  const win = await openPage("./bar.html", {
    width: 200, height: HEIGHT, focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
  });
  let width = 200;
  const place = () => {
    const display = screen.getAllDisplays().find((one) => String(one.id) === displayId);
    if (!display) return;
    const { x, y, width: across } = display.workArea;
    win.setBounds({ x: Math.round(x + (across - width) / 2), y: y + FROM_TOP, width, height: HEIGHT });
  };
  win.setContentProtection(true);
  win.setAlwaysOnTop(true, "screen-saver");
  win.webContents.ipc.on("stop", onStop);
  win.webContents.ipc.on("size", (_event, next) => {
    width = next;
    place();
    win.showInactive();
  });
  return {
    say: (text) => win.webContents.send("show", text),
    place,
    letClicksThrough: (through) => win.setIgnoreMouseEvents(through),
    close: () => win.destroy(),
  };
}
