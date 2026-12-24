import { spawn } from "node:child_process";
import readline from "node:readline";

// Node ends a child together with this process unless it is detached; this one has to stay to release what a bot holds.
const launch = (file, programs, stdout) => spawn(file, programs, { windowsHide: true, detached: true, stdio: ["pipe", stdout, "ignore"] });

const closed = (child) => new Promise((resolve) => { child.on("close", resolve); });

async function cleanUp(file, programs) {
  const child = launch(file, programs, "ignore");
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  child.stdin.end("clean\n");
  await closed(child);
}

export function startGuard({ file, programs, onOver }) {
  const child = launch(file, programs, "pipe");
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
    answers.get(about)?.(news);
    answers.delete(about);
  });
  const gone = closed(child).then(async () => {
    if (!isOver) await cleanUp(file, programs);
    over("failed");
    for (const answer of answers.values()) answer("stopped");
  });
  return {
    gone,
    async begin(real) {
      const id = String(++lastId);
      return { id, answer: await ask(id, `begin ${id} ${real ? "real" : "background"}`) };
    },
    end: (id, stays) => ask(id, `end ${id} ${stays ? "stays" : "back"}`),
    barAt: ({ x, y, width, height }) => say(`bar ${x} ${y} ${width} ${height}`),
    stop: (why) => say(`stop ${why}`),
    leave() {
      isOver = true;
      say("leave");
    },
  };
}
