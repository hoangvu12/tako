import { parentPort, workerData } from "node:worker_threads";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSDeferredPromise } from "quickjs-emscripten-core";

import { SCRIPT_LIMITS, type FromWorker, type ScriptEnd, type ToWorker, type WorkerInput } from "./run-script.ts";

const FILE = "script.js";
const SHOWN_LINE_CHARS = 120;

const PRELUDE = `(ask, sleep, log, commands) => {
  const { stringify, parse } = JSON, text = String, Failed = Error;
  const { keys, setPrototypeOf } = Object, { get } = Reflect, { isArray } = Array;
  const shown = (value) => {
    if (typeof value === "string") return value;
    try { return stringify(value) ?? text(value); } catch { return text(value); }
  };
  const throwsOnMissingField = new Proxy(Object.prototype, { get: (prototype, field, record) => {
    if (typeof field === "symbol" || field in prototype || field === "toJSON" || field === "then") return get(prototype, field, record);
    throw new Failed('no field "' + field + '" here, only: ' + keys(record).join(", "));
  } });
  const strict = (_name, value) => typeof value === "object" && value && !isArray(value) ? setPrototypeOf(value, throwsOnMissingField) : value;
  const run = (program) => async (command, args = {}) => {
    const { stack } = new Failed();
    const raw = await ask(program, text(command), stringify(args)), answer = parse(raw);
    if (answer.ok) return commands === "apps" ? parse(raw, strict).value : answer.value;
    const failure = new Failed(program + " " + command + ": " + answer.error);
    failure.stack = stack;
    if (answer.details !== undefined) failure.details = answer.details;
    throw failure;
  };
  if (commands === "apps") {
    globalThis.app = (name, action, input) => run(text(name))(action, input);
    return shown;
  }
  if (commands === "tako") globalThis.tako = run("tako");
  else {
    globalThis.desktop = run("desktop");
    globalThis.browser = run("browser");
  }
  globalThis.sleep = async (ms) => { await sleep(ms); };
  const say = (...values) => { log(values.map(shown).join(" ")); };
  globalThis.console = { log: say, info: say, debug: say, warn: say, error: say };
  return shown;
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

function finish(ok: boolean, last?: string, returned?: string): void {
  if (last !== undefined) say(last);
  send({ done: { ok, cut, returned, said: `${output}${cut ? `(cut off after ${SCRIPT_LIMITS.outputChars} characters)` : ""}`.trimEnd() } satisfies ScriptEnd });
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
const shown = context.unwrapResult(context.callFunction(context.unwrapResult(context.evalCode(PRELUDE, "commands.js")), context.undefined, ask, sleep, log, context.newString(commands)));

send({ ready: true });
const started = context.evalCode(`(async () => {${code}\n})()`, FILE);
const script = started.error ? null : started.value;

function goOn(): void {
  const jobs = runtime.executePendingJobs();
  if (jobs.error) return finish(false, failure(context.dump(jobs.error)));
  if (waiting.size || sleeping) return;
  const state = context.getPromiseState(script!);
  if (state.type === "pending") return finish(false, "The script waits for something that never comes, so it was stopped.");
  if (state.type === "rejected") return finish(false, failure(context.dump(state.error)));
  if (context.typeof(state.value) === "undefined") return finish(true);
  const returned = context.getString(context.unwrapResult(context.callFunction(shown, context.undefined, state.value)));
  finish(true, `Returned: ${returned}`, returned);
}

parentPort!.on("message", ({ step, answer }: ToWorker) => {
  const promise = waiting.get(step)!;
  waiting.delete(step);
  promise.resolve(context.newString(JSON.stringify(answer)));
  goOn();
});

if (started.error) finish(false, failure(context.dump(started.error)));
else goOn();
