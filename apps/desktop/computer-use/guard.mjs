import { spawn } from "node:child_process";
import readline from "node:readline";

// Node ends a child together with this process unless it is detached; this one has to stay to release what a bot holds.
const launch = ({ file, appPid, programs }, stdout) => spawn(file, [String(appPid), ...programs], { windowsHide: true, detached: true, stdio: ["pipe", stdout, "ignore"] });

const closed = (child) => new Promise((resolve) => { child.on("close", resolve); });

async function cleanUp(program) {
  const child = launch(program, "ignore");
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  child.stdin.end("clean\n");
  await closed(child);
}

/** `corner` is null while it is minimized. */
function windowOf(about) {
  const [window, x, y] = about.split(",");
  return { window, corner: y ? { x: Number(x), y: Number(y) } : null };
}
const rectOf = ([x, y, width, height]) => ({ x, y, width, height });
const numberOf = (window) => window?.slice("w-".length) ?? "0";

function lineOf({ x, y, window, fromCornerOf, page }) {
  if (page) return ["page", x, y, page.width, page.height, Buffer.from(page.title).toString("base64")].join(" ");
  return fromCornerOf ? `window ${x} ${y} ${numberOf(fromCornerOf)}` : `screen ${x} ${y} ${numberOf(window)}`;
}

export function startGuard({ onOver, onWindow, ...program }) {
  const child = launch(program, "pipe");
  const answers = new Map();
  let lastId = 0;
  let isOver = false;
  const over = (by) => {
    if (isOver) return;
    isOver = true;
    onOver(by);
  };
  const say = (line) => child.stdin.write(`${line}\n`);
  const ask = (id, line) => new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve("stopped");
    answers.set(id, resolve);
    say(line);
  });
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    const [news, about] = line.split(" ");
    if (news === "over") return over(about);
    if (news === "window") return onWindow(windowOf(about));
    answers.get(about)?.(news);
    answers.delete(about);
  });
  const gone = closed(child).then(async () => {
    if (!isOver) await cleanUp(program);
    over("failed");
    for (const answer of answers.values()) answer("stopped");
  });
  return {
    gone,
    async begin(real, targets) {
      const id = String(++lastId);
      return { id, answer: await ask(id, ["begin", id, real ? "real" : "background", ...targets].join(" ")) };
    },
    end: (id, stays) => ask(id, `end ${id} ${stays ? "stays" : "back"}`),
    async find(place) {
      const id = String(++lastId);
      const [sight, window, ...numbers] = (await ask(id, `spot ${id} ${lineOf(place)}`)).split(",");
      const [x, y, ...bounds] = numbers.map(Number);
      return window ? { window, x, y, bounds: rectOf(bounds), isCovered: sight === "covered" } : null;
    },
    barAt: ({ x, y, width, height }) => say(`bar ${x} ${y} ${width} ${height}`),
    stop: (why) => say(`stop ${why}`),
    leave() {
      isOver = true;
      say("leave");
    },
  };
}
