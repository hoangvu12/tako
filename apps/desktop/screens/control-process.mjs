import { spawn } from "node:child_process";
import readline from "node:readline";

import { controlLine } from "./control-lines.mjs";

const NEWS = {
  ready: { control: "on" },
  person: { control: "off", because: "person" },
  allowed: { refused: null },
  "refused admin": { refused: "admin" },
  "refused prompt": { refused: "prompt" },
};
const LAST_NEWS_ARRIVES_MS = 200;
const { parentPort } = process;
let control = null;

function start({ file, area }, page) {
  // Node ends a child together with this process unless it is detached; this one has to stay to release what it holds.
  const helper = spawn(file, [], { windowsHide: true, detached: true, stdio: ["pipe", "pipe", "ignore"] });
  let over = false;
  const say = (news) => {
    if (over) return;
    over = news.control === "off";
    page.postMessage(news);
    parentPort.postMessage(news);
  };
  const write = (line) => { if (!over && line) helper.stdin.write(`${line}\n`); };
  const move = ({ x, y, width, height }) => write(`area ${x} ${y} ${width} ${height}`);
  const stop = () => {
    over = true;
    helper.stdin.end();
  };
  const gone = () => {
    say({ control: "off", because: "failed" });
    setTimeout(() => process.exit(), LAST_NEWS_ARRIVES_MS);
  };
  helper.stdin.on("error", gone);
  helper.on("error", gone);
  helper.on("close", gone);
  readline.createInterface({ input: helper.stdout }).on("line", (line) => say(NEWS[line]));
  page.on("message", ({ data }) => { if (data.stop) stop(); else write(controlLine(data)); });
  page.on("close", stop);
  page.start();
  move(area);
  return { move, stop };
}

parentPort.on("message", ({ data, ports }) => {
  if (!control) control = start(data, ports[0]);
  else if (data.stop) control.stop();
  else control.move(data.area);
});
