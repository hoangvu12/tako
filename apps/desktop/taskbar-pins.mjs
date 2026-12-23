import fs from "node:fs";
import path from "node:path";

export const taskbarPinsFolder = (appData) => path.join(appData, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar");

const folderOf = (exe) => path.win32.dirname(exe).toLowerCase();

/** Windows keeps a taskbar pin on the exe it was made from, so an update that renames the exe leaves the pin dead. */
export function repointDeadTaskbarPins({ shell, folder, execPath }) {
  if (!fs.existsSync(folder)) return;
  for (const name of fs.readdirSync(folder).filter((name) => name.endsWith(".lnk"))) {
    const pin = path.join(folder, name);
    try {
      const { target } = shell.readShortcutLink(pin);
      if (folderOf(target) === folderOf(execPath) && !fs.existsSync(target)) shell.writeShortcutLink(pin, "update", { target: execPath, icon: execPath, iconIndex: 0 });
    } catch {}
  }
}
