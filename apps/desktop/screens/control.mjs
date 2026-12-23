import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, MessageChannelMain, utilityProcess } from "electron";

const FILE = "screen-control.exe";
const LETS_GO_WITHIN_MS = 3_000;
const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const helperFile = () => (app.isPackaged ? path.join(process.resourcesPath, FILE) : here(`../../../dist-native/screen-control/${FILE}`));

// Windows holds up this process while someone drags one of the app's own windows, which may be the very drag.
export function startControl({ page, area, onNews, onGone }) {
  const child = utilityProcess.fork(here("./control-process.mjs"));
  const { port1, port2 } = new MessageChannelMain();
  child.postMessage({ file: helperFile(), area }, [port1]);
  page.postMessage("control-port", null, [port2]);
  let told = false;
  let gone = false;
  child.on("message", onNews);
  const everythingReleased = new Promise((resolve) => child.once("exit", () => {
    gone = true;
    onGone();
    if (told) resolve();
    else setTimeout(resolve, LETS_GO_WITHIN_MS);
  }));
  return {
    everythingReleased,
    move: (next) => child.postMessage({ area: next }),
    stop() {
      if (gone) return;
      told = true;
      child.postMessage({ stop: true });
      const late = setTimeout(() => child.kill(), LETS_GO_WITHIN_MS);
      child.once("exit", () => clearTimeout(late));
    },
  };
}
