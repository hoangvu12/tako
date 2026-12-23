import { spawn } from "node:child_process";
import readline from "node:readline";

export const ANSWER_WITHIN_MS = 4_000;
const FAILED = Object.freeze({ found: "failed" });

export function createHelper({ command, args, answerWithinMs = ANSWER_WITHIN_MS, log = () => {} }) {
  let running = null, isOpen = false, overlays = [], lastId = 0, queue = Promise.resolve();

  function start() {
    const child = spawn(command, args, { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    const helper = { child, answered: null };
    const gone = (why) => {
      if (running === helper) running = null;
      if (why) log(`point helper: ${why}`);
      helper.answered?.(FAILED);
    };
    child.on("error", (error) => gone(error.message));
    child.on("exit", (code) => gone(code ? `exit ${code}` : ""));
    child.stdin.on("error", () => {});
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      const answer = JSON.parse(line);
      if (answer.id === lastId) helper.answered?.(answer);
    });
    child.stdin.write(`overlays ${overlays.join(",")}\n`);
    return helper;
  }

  function ask(verb, numbers) {
    const answer = queue.then(() => new Promise((resolve) => {
      const helper = (running ??= start());
      const tooLong = setTimeout(() => {
        helper.child.kill();
        running = null;
        log(`point helper: no answer to ${verb}`);
        helper.answered(FAILED);
      }, answerWithinMs);
      helper.answered = (found) => {
        helper.answered = null;
        clearTimeout(tooLong);
        resolve(found);
      };
      helper.child.stdin.write(`${++lastId} ${verb} ${numbers.map(Math.round).join(",")}\n`);
    }));
    queue = answer;
    return answer;
  }

  return {
    open(overlayHandles) {
      isOpen = true;
      overlays = overlayHandles;
      running ??= start();
    },
    look: (physicalPoint) => ask("look", [physicalPoint.x, physicalPoint.y]),
    take: (physicalPoint) => ask("take", [physicalPoint.x, physicalPoint.y]),
    takeArea: (physicalBox) => ask("area", [physicalBox.x, physicalBox.y, physicalBox.width, physicalBox.height]),
    closeWhenAnswered() {
      isOpen = false;
      queue = queue.then(() => {
        if (isOpen) return;
        running?.child.stdin.end();
        running = null;
      });
    },
  };
}
