import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";

import { freePort, portTaken, reapServer, strandedServerOn } from "./server-port.mjs";

const APP = "/Applications/Tako.app/Contents/MacOS/Tako";
const HELPER = "/Applications/Tako.app/Contents/Frameworks/Tako Helper.app/Contents/MacOS/Tako Helper --type=utility --utility-sub-type=node.mojom.NodeService";


test("strandedServerOn reads the listener and its parent from lsof and ps", async () => {
  const calls = [];
  const exec = async (file, args) => {
    calls.push([file, ...args].join(" "));
    if (file === "lsof") return "777\n";
    if (args.includes("ppid=")) return ` 1 ${HELPER}\n`;
    return "";
  };
  assert.equal(await strandedServerOn(8799, { execPath: APP, platform: "darwin", exec }), 777);
  assert.match(calls[0], /^lsof -nP -iTCP:8799 -sTCP:LISTEN -t$/);
  const running = async (file, args) => (file === "lsof" ? "777" : args.includes("ppid=") ? ` 555 ${HELPER}` : APP);
  assert.equal(await strandedServerOn(8799, { execPath: APP, platform: "darwin", exec: running }), null);
  assert.equal(await strandedServerOn(8799, { execPath: APP, platform: "win32", exec }), null, "never on Windows");
});

test("reapServer stops a real process holding the port and waits for the port to free", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ["-e", `require("net").createServer().listen(${port}, "127.0.0.1", () => console.log("up"))`], { stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((resolve) => child.stdout.once("data", resolve));
  assert.equal(await portTaken(port), true);
  assert.equal(await reapServer(child.pid, port), true);
  assert.equal(await portTaken(port), false);
});
