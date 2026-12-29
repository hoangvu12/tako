import { EventEmitter } from "node:events";
import { installTrailMain } from "../trail-main.mjs";
import { configureTrail, createTrailWriter } from "../trail.mjs";
import { keepGoingAfterErrors } from "../unexpected-errors.mjs";

const logDir = process.argv[2];
const app = new EventEmitter();
const ipcMain = { on() {}, handle() {} };
const writer = configureTrail({ src: "main", writer: createTrailWriter({ dir: logDir, prefix: "trail", capBytes: 1_000_000 }) });
installTrailMain({ ipcMain, app, logDir, writer });
keepGoingAfterErrors({ app, ipcMain, mainWindow: () => null });
setImmediate(() => { throw new TypeError("window is gone"); });
setTimeout(() => {
  void Promise.reject(new Error("answer never came"));
  setImmediate(() => writer.flush().then(() => process.exit(0)));
}, 20);
