import { screen } from "electron";

import { openPage } from "./window.mjs";

const HEIGHT = 40;
const FROM_TOP = 12;

export async function showWatchedBar({ displayId, signal, onStop }) {
  const win = await openPage("./bar.html", {
    signal, width: 200, height: HEIGHT, focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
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
  win.webContents.on("render-process-gone", onStop);
  win.on("closed", onStop);
  win.webContents.ipc.on("size", (_event, next) => {
    if (win.isDestroyed()) return;
    width = next;
    place();
    win.showInactive();
  });
  return {
    place,
    say(text, { clicksGoThrough }) {
      if (win.isDestroyed()) return;
      win.webContents.send("show", text);
      win.setIgnoreMouseEvents(clicksGoThrough);
    },
    close: () => { if (!win.isDestroyed()) win.destroy(); },
  };
}
