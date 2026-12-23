/** When the person last typed in this app's window (`window()`), as a function. A window first seen counts as typed in just
 * then: a key pressed before the watch is unknown, never "long ago". */
export function watchTyping(window, now = Date.now) {
  let last = 0;
  const watched = new WeakSet();
  return () => {
    const win = window();
    if (win && !win.isDestroyed() && !watched.has(win.webContents)) {
      watched.add(win.webContents);
      win.webContents.on("before-input-event", () => { last = now(); });
      last = now();
    }
    return last;
  };
}
