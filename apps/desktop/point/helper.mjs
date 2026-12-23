import { spawn } from "node:child_process";
import readline from "node:readline";

export const ANSWER_WITHIN_MS = 4_000;
const START_WITHIN_MS = 20_000;
const FAILED = Object.freeze({ found: "failed" });

export function createHelper({ command, args, answerWithinMs = ANSWER_WITHIN_MS, log = () => {} }) {
  let running = null, isOpen = false, overlays = [], lastId = 0, queue = Promise.resolve();

  function start() {
    const child = spawn(command, args, { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    const helper = { child, answered: null };
    let tellStarted;
    helper.started = new Promise((resolve) => { tellStarted = resolve; });
    const tooSlow = setTimeout(() => {
      log("point helper: did not start");
      child.kill();
    }, START_WITHIN_MS);
    const settle = (isReady) => {
      clearTimeout(tooSlow);
      tellStarted(isReady);
    };
    const gone = (why) => {
      settle(false);
      if (running === helper) running = null;
      if (why) log(`point helper: ${why}`);
      helper.answered?.(FAILED);
    };
    child.on("error", (error) => gone(error.message));
    child.on("exit", (code) => gone(code ? `exit ${code}` : ""));
    child.stdin.on("error", () => {});
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      let answer;
      try { answer = JSON.parse(line); } catch {
        child.kill();
        return gone("broken answer");
      }
      if (answer.ready) settle(true);
      else if (answer.id === lastId) helper.answered?.(answer);
    });
    return helper;
  }

  const tellOverlays = ({ child }) => child.stdin.write(`overlays ${overlays.join(",")}\n`);
  function startForOpening() {
    running = start();
    tellOverlays(running);
    return running;
  }

  function ask(verb, numbers, signal) {
    const answer = queue.then(async () => {
      if (signal.aborted) return FAILED;
      const helper = running ?? startForOpening();
      if (!await helper.started || signal.aborted) return FAILED;
      return new Promise((resolve) => {
        const giveUp = () => {
          helper.child.kill();
          running = null;
          helper.answered(FAILED);
        };
        const tooLong = setTimeout(() => {
          log(`point helper: no answer to ${verb}`);
          giveUp();
        }, answerWithinMs);
        signal.addEventListener("abort", giveUp);
        helper.answered = (found) => {
          helper.answered = null;
          clearTimeout(tooLong);
          signal.removeEventListener("abort", giveUp);
          resolve(found);
        };
        helper.child.stdin.write(`${++lastId} ${verb} ${numbers.map(Math.round).join(",")}\n`);
      });
    });
    queue = answer;
    return answer;
  }

  return {
    async startOnce() {
      const { child, started } = start();
      if (await started) child.stdin.end();
    },
    open(overlayHandles) {
      isOpen = true;
      overlays = overlayHandles;
      if (running) tellOverlays(running); else startForOpening();
    },
    look: (physicalPoint, signal) => ask("look", [physicalPoint.x, physicalPoint.y], signal),
    take: (physicalPoint, signal) => ask("take", [physicalPoint.x, physicalPoint.y], signal),
    takeArea: (physicalBox, signal) => ask("area", [physicalBox.x, physicalBox.y, physicalBox.width, physicalBox.height], signal),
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
