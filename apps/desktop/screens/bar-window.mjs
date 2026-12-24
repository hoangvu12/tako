import { screen } from "electron";

import { openPage } from "./window.mjs";

const HEIGHT = 40;
const FROM_TOP = 12;
const BETWEEN = 8;
const openBars = new Set();

function firstFreeRow(displayId) {
  const taken = new Set([...openBars].filter((bar) => bar.displayId === displayId).map(({ row }) => row));
  let row = 0;
  while (taken.has(row)) row += 1;
  return row;
}

/** A bar at the top of a screen. Bars on one screen are below each other, and each keeps its row until it closes. */
export async function openBar(page, { signal, display, onStop, onGone, onPlaced, ...look }) {
  const win = await openPage(page, {
    signal, width: 200, height: HEIGHT, focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, ...look,
  });
  const bar = { displayId: null, row: 0 };
  let width = 200;
  const place = () => {
    const shownOn = display();
    if (!shownOn) return;
    if (bar.displayId !== shownOn.id) Object.assign(bar, { displayId: shownOn.id, row: firstFreeRow(shownOn.id) });
    const { x, y, width: across } = shownOn.workArea;
    const bounds = { x: Math.round(x + (across - width) / 2), y: y + FROM_TOP + bar.row * (HEIGHT + BETWEEN), width, height: HEIGHT };
    win.setBounds(bounds);
    onPlaced?.(screen.dipToScreenRect(win, bounds));
  };
  openBars.add(bar);
  win.setContentProtection(true);
  win.setAlwaysOnTop(true, "screen-saver");
  win.webContents.ipc.on("stop", onStop);
  win.webContents.on("render-process-gone", onGone);
  const displaysChange = ["display-added", "display-removed", "display-metrics-changed"];
  for (const change of displaysChange) screen.on(change, place);
  win.on("closed", () => {
    openBars.delete(bar);
    for (const change of displaysChange) screen.off(change, place);
    onGone();
  });
  win.webContents.ipc.on("size", (_event, next) => {
    width = next;
    place();
    if (!win.isVisible()) win.showInactive();
  });
  const whileOpen = (run) => (...args) => { if (!win.isDestroyed()) run(...args); };
  return {
    win,
    show: whileOpen((what) => win.webContents.send("show", what)),
    letClicksThrough: whileOpen((on) => win.setIgnoreMouseEvents(on)),
    close: whileOpen(() => win.destroy()),
  };
}
