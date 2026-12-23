import { spawn } from "node:child_process";
import readline from "node:readline";

export const ANSWER_WITHIN_MS = 4_000;
const FAILED = Object.freeze({ found: "failed" });

/** The program that says what is at a point of the screen. It answers one question at a time; one that takes longer than
 * `answerWithinMs` is given up on, and the next question starts a new one. */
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
    /** Starts it, so the first answer comes sooner. `through` are the window handles it looks through. */
    open(through) {
      isOpen = true;
      overlays = through;
      running ??= start();
    },
    /** What a pointer at `point` rests on: only what an outline needs. All numbers are physical pixels. */
    look: ({ x, y }) => ask("look", [x, y]),
    /** Everything about it, with its picture. */
    take: ({ x, y }) => ask("take", [x, y]),
    takeArea: ({ x, y, width, height }) => ask("area", [x, y, width, height]),
    /** Ends it once what was asked is answered. */
    close() {
      isOpen = false;
      queue = queue.then(() => {
        if (isOpen) return;
        running?.child.stdin.end();
        running = null;
      });
    },
  };
}
