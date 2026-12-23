import { spawn } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { app } from "electron";

import { controlLine } from "./control-lines.mjs";

const FILE = "screen-control.exe";
const GONE_WITHIN_MS = 2_000;
const helperFile = () => (app.isPackaged ? path.join(process.resourcesPath, FILE) : fileURLToPath(new URL(`../../../dist-native/screen-control/${FILE}`, import.meta.url)));
const areaLine = ({ x, y, width, height }) => `area ${x} ${y} ${width} ${height}`;

export function startControlHelper({ area, onReady, onPerson, onRefused, onAllowed, onGone, file = helperFile() }) {
  const child = spawn(file, [], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  let stopping = false;
  const write = (text) => { if (!stopping) child.stdin.write(`${text}\n`); };
  const heard = { ready: onReady, person: onPerson, allowed: onAllowed, "refused admin": () => onRefused("admin"), "refused prompt": () => onRefused("prompt") };
  const gone = () => { if (!stopping) { stopping = true; onGone(); } };
  child.stdin.on("error", gone);
  child.on("error", gone);
  child.on("close", gone);
  readline.createInterface({ input: child.stdout }).on("line", (news) => { if (!stopping) heard[news]?.(); });
  write(areaLine(area));
  return {
    act(input) {
      const text = controlLine(input);
      if (text) write(text);
    },
    move: (next) => write(areaLine(next)),
    stop() {
      if (stopping) return;
      stopping = true;
      child.stdin.end();
      const late = setTimeout(() => child.kill(), GONE_WITHIN_MS);
      child.once("close", () => clearTimeout(late));
    },
  };
}
