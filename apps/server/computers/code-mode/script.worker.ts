import { parentPort, workerData } from "node:worker_threads";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSDeferredPromise } from "quickjs-emscripten-core";

import { SCRIPT_LIMITS, type FromWorker, type ScriptEnd, type ToWorker, type WorkerInput } from "./run-script.ts";

const FILE = "script.js";
const SHOWN_LINE_CHARS = 120;

const PRELUDE = `(ask, sleep, log, commands) => {
  const { stringify, parse } = JSON, text = String, Failed = Error, failedSteps = new WeakMap();
  const shown = (value) => {
    if (typeof value === "string") return value;
    try { return stringify(value) ?? text(value); } catch { return text(value); }
  };
  const run = (program) => async (command, args = {}) => {
    const { stack } = new Failed();
    const answer = parse(await ask(program, text(command), stringify(args)));
    if (answer.ok) return answer.value;
    const failure = new Failed(program + " " + command + ": " + answer.error);
    failure.stack = stack;
    failedSteps.set(failure, answer.step);
    if (answer.details !== undefined) failure.details = answer.details;
    throw failure;
  };
  if (commands === "tako") globalThis.tako = run("tako");
  else if (commands === "control") {
    const step = run("control"), beside = (more) => typeof more === "string" ? { near: more } : more ?? {};
    const named = (name, more) => ({ ...(typeof name === "number" ? { number: name } : { name }), ...beside(more) });
    Object.assign(globalThis, {
      open: (url) => step("open", { url }),
      press: (name, more) => step("press", named(name, more)),
      type: (name, value, more) => step("type", { ...named(name, more), text: text(value) }),
      choose: (name, option, more) => step("choose", { ...named(name, more), text: text(option) }),
      key: (key) => step("key", { text: text(key) }),
      waitFor: (shown, seconds) => step("wait", { text: text(shown), ...(seconds === undefined ? {} : { seconds }) }),
      read: (near) => step("read", near === undefined ? {} : { near: text(near) }),
      list: () => step("list"),
      question: () => step("question"),
    });
  } else {
    globalThis.desktop = run("desktop");
    globalThis.browser = run("browser");
  }
  globalThis.sleep = async (ms) => { await sleep(ms); };
  const say = (...values) => { log(values.map(shown).join(" ")); };
  globalThis.console = { log: say, info: say, debug: say, warn: say, error: say };
  return { shown, failedStep: (thrown) => failedSteps.get(thrown) };
}`;

const { script: code, commands } = workerData as WorkerInput;
const send = (message: FromWorker) => parentPort!.postMessage(message);

let output = "";
let cut = false;
function say(line: string): void {
  const left = SCRIPT_LIMITS.outputChars - output.length;
  cut ||= line.length > left;
  if (left > 0) output += `${line.slice(0, left)}\n`;
}

function finish(ok: boolean, last?: string, ending: Pick<ScriptEnd, "returned" | "failedStep" | "threw"> = {}): void {
  if (last !== undefined) say(last);
  send({ done: { ok, cut, ...ending, said: `${output}${cut ? `(cut off after ${SCRIPT_LIMITS.outputChars} characters)` : ""}`.trimEnd() } satisfies ScriptEnd });
}

function failure(thrown: unknown): string {
  const { name, message, stack, details } = (typeof thrown === "object" && thrown ? thrown : {}) as { name?: string; message?: string; stack?: string; details?: unknown };
  if (message === undefined) return `The script threw ${JSON.stringify(thrown)}`;
  if (name === "InternalError" && message === "out of memory") return `The script used more than ${SCRIPT_LIMITS.memoryMb} MB of memory and was stopped.`;
  const line = Number(/script\.js:(\d+)/.exec(stack ?? "")?.[1]) || undefined;
  const written = line ? code.split("\n")[line - 1]?.trim().slice(0, SHOWN_LINE_CHARS) : "";
  return `${line ? `Line ${line}: ` : ""}${name && name !== "Error" ? `${name}: ` : ""}${message}${details === undefined ? "" : `\n${JSON.stringify(details)}`}${written ? `\nThat line: ${written}` : ""}`;
}

const sandbox = await newQuickJSWASMModuleFromVariant(variant);
const runtime = sandbox.newRuntime({ memoryLimitBytes: SCRIPT_LIMITS.memoryMb * 1024 * 1024 });
const context = runtime.newContext();
const waiting = new Map<number, QuickJSDeferredPromise>();
let lastStep = 0;
let sleeping = 0;

const ask = context.newFunction("ask", (program, command, args) => {
  const promise = context.newPromise();
  const step = ++lastStep;
  waiting.set(step, promise);
  send({ step, ask: { program: context.getString(program), command: context.getString(command), args: JSON.parse(context.getString(args)) as Record<string, unknown> } });
  return promise.handle;
});
const sleep = context.newFunction("sleep", (ms) => {
  const promise = context.newPromise();
  sleeping += 1;
  setTimeout(() => {
    sleeping -= 1;
    promise.resolve(context.undefined);
    goOn();
  }, context.getNumber(ms));
  return promise.handle;
});
const log = context.newFunction("log", (line) => say(context.getString(line)));
const prelude = context.unwrapResult(context.callFunction(context.unwrapResult(context.evalCode(PRELUDE, "commands.js")), context.undefined, ask, sleep, log, context.newString(commands)));
const shown = context.getProp(prelude, "shown"), failedStepOf = context.getProp(prelude, "failedStep");

send({ ready: true });
const started = context.evalCode(`(async () => {${code}\n})()`, FILE);
const script = started.error ? null : started.value;

function goOn(): void {
  const jobs = runtime.executePendingJobs();
  if (jobs.error) return finish(false, failure(context.dump(jobs.error)));
  if (waiting.size || sleeping) return;
  const state = context.getPromiseState(script!);
  if (state.type === "pending") return finish(false, "The script waits for something that never comes, so it was stopped.");
  if (state.type === "rejected") {
    const failedStep = context.callFunction(failedStepOf, context.undefined, state.error);
    return finish(false, failure(context.dump(state.error)), { threw: true, failedStep: failedStep.error ? undefined : context.dump(failedStep.value) as number | undefined });
  }
  if (context.typeof(state.value) === "undefined") return finish(true);
  const returned = context.getString(context.unwrapResult(context.callFunction(shown, context.undefined, state.value)));
  finish(true, `Returned: ${returned}`, { returned });
}

parentPort!.on("message", ({ step, answer }: ToWorker) => {
  const promise = waiting.get(step)!;
  waiting.delete(step);
  promise.resolve(context.newString(JSON.stringify({ ...answer, step })));
  goOn();
});

if (started.error) finish(false, failure(context.dump(started.error)));
else goOn();
