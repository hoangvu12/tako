export function keepGoingAfterErrors({ app, ipcMain, mainWindow }) {
  const told = new Set();
  let waiting = false;
  const inFront = () => {
    const win = mainWindow();
    return win && !win.isDestroyed() && win.isVisible() && win.isFocused() ? win : null;
  };
  const tellPage = () => { if (waiting) inFront()?.webContents.send("unexpected-error:happened"); };
  ipcMain.handle("unexpected-error:take", () => {
    if (!waiting || !inFront()) return false;
    waiting = false;
    return true;
  });
  app.on("browser-window-focus", tellPage);
  process.on("uncaughtException", (error) => {
    const what = String(error?.stack ?? error);
    if (told.has(what)) return;
    told.add(what);
    waiting = true;
    tellPage();
  });
}
