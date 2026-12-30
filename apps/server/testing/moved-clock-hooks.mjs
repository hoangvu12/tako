import { AsyncResource } from "node:async_hooks";
import { subscribe } from "node:diagnostics_channel";
import { existsSync, openSync, readFileSync, writeSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createServer } from "node:net";
import { join } from "node:path";
import timersPromises from "node:timers/promises";

const dataDir = process.env.TAKO_DATA_DIR;
if (!dataDir || ![dataDir, `${dataDir}-home`].includes(process.env.HOME) || process.env.TAKO_TEST_MOVED_CLOCK !== "1") {
  throw new Error("The moved clock requires an explicitly isolated fixture");
}
const TAKEN_SO_CHILDREN_REFUSE_TO_LOAD_IT = "taken";
process.env.TAKO_TEST_MOVED_CLOCK = TAKEN_SO_CHILDREN_REFUSE_TO_LOAD_IT;

const real = { Date, now: Date.now.bind(Date), setTimeout, clearTimeout, setInterval, clearInterval, setImmediate };
const LONGEST_DELAY_MS = 2_147_483_647, WORK_ENDS_WITHIN_MS = 10_000, QUIET_TURNS = 3;
const file = join(dataDir, "moved-clock.json");
let ahead = existsSync(file) ? JSON.parse(readFileSync(file, "utf8").split("\n")[0]).ahead : 0;
const now = () => real.now() + ahead;

const waiting = new Set();
const byNumber = new Map();
let made = 0, armed = 0;

class MovedTimer {
  #run;
  #every;
  #under;
  #keepsProcess = true;

  constructor(run, delay, args, every) {
    const whole = Math.trunc(Number(delay));
    this.delay = whole >= 1 && whole <= LONGEST_DELAY_MS ? whole : 1;
    this.#run = AsyncResource.bind(() => run.apply(this, args));
    this.#every = every;
    this.number = ++made;
    this.refresh();
  }

  refresh() {
    this.due = now() + this.delay;
    this.order = ++armed;
    waiting.add(this);
    this.arm();
    return this;
  }

  arm() {
    real.clearTimeout(this.#under);
    this.#under = real.setTimeout(() => this.fire(), Math.max(0, this.due - now()));
    if (!this.#keepsProcess) this.#under.unref();
  }

  fire() {
    if (!waiting.delete(this)) return;
    real.clearTimeout(this.#under);
    if (this.#every) this.refresh();
    this.#run();
  }

  close() {
    waiting.delete(this);
    byNumber.delete(this.number);
    real.clearTimeout(this.#under);
    return this;
  }

  ref() {
    this.#keepsProcess = true;
    this.#under.ref();
    return this;
  }

  unref() {
    this.#keepsProcess = false;
    this.#under.unref();
    return this;
  }

  hasRef() {
    return this.#keepsProcess;
  }

  [Symbol.toPrimitive]() {
    byNumber.set(this.number, this);
    return this.number;
  }

  [Symbol.dispose]() {
    this.close();
  }
}

function isCalledByNodeItself(setter) {
  const caller = {}, limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 1;
  Error.captureStackTrace(caller, setter);
  Error.stackTraceLimit = limit;
  return /at (?:.*\()?node:/.test(caller.stack);
}

function movedSetTimeout(run, delay, ...args) {
  return isCalledByNodeItself(movedSetTimeout) ? real.setTimeout(run, delay, ...args) : new MovedTimer(run, delay, args, false);
}

function movedSetInterval(run, delay, ...args) {
  return isCalledByNodeItself(movedSetInterval) ? real.setInterval(run, delay, ...args) : new MovedTimer(run, delay, args, true);
}

function movedClear(timer) {
  const moved = timer instanceof MovedTimer ? timer : byNumber.get(Number(timer));
  if (moved) moved.close();
  else real.clearTimeout(timer);
}

function movedWait(delay, value, { signal, ref = true } = {}) {
  return new Promise((resolve, reject) => {
    const refuse = () => reject(Object.assign(new Error("The operation was aborted", { cause: signal.reason }), { name: "AbortError", code: "ABORT_ERR" }));
    if (signal?.aborted) return refuse();
    const stop = () => {
      timer.close();
      refuse();
    };
    const timer = new MovedTimer(() => {
      signal?.removeEventListener("abort", stop);
      resolve(value);
    }, delay, [], false);
    if (!ref) timer.unref();
    signal?.addEventListener("abort", stop, { once: true });
  });
}

globalThis.Date = new Proxy(real.Date, {
  apply: () => new real.Date(now()).toString(),
  construct: (target, args, asked) => Reflect.construct(target, args.length ? args : [now()], asked === globalThis.Date ? target : asked),
  get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
});
Object.assign(globalThis, { setTimeout: movedSetTimeout, setInterval: movedSetInterval, clearTimeout: movedClear, clearInterval: movedClear });
timersPromises.setTimeout = movedWait;
syncBuiltinESMExports();

const openCalls = new Map();
const callEnds = ({ request }) => openCalls.delete(request);
subscribe("undici:request:create", ({ request }) => {
  if (!request.upgrade) openCalls.set(request, `${request.method} ${request.origin}${request.path}`);
});
subscribe("undici:request:trailers", callEnds);
subscribe("undici:request:error", callEnds);
subscribe("http.client.request.start", ({ request }) => {
  openCalls.set(request, `${request.method} ${request.protocol}//${request.host}${request.path}`);
  for (const end of ["close", "upgrade"]) request.once(end, () => callEnds({ request }));
});

function workUnderWay(mayCallsStayOpen) {
  const requests = process.getActiveResourcesInfo().filter((name) => /^(FSReq|CloseReq|GetAddrInfoReq|GetNameInfoReq)/.test(name));
  return mayCallsStayOpen ? requests : [...requests, ...openCalls.values()];
}

function matchRealTimersToMovedClock() {
  for (const timer of waiting) timer.arm();
}

async function workEnds(mayCallsStayOpen) {
  const started = performance.now();
  for (let quiet = 0, doRealTimersMatch = false; quiet < QUIET_TURNS;) {
    await new Promise((resolve) => real.setImmediate(resolve));
    const underWay = workUnderWay(mayCallsStayOpen);
    quiet = underWay.length ? 0 : quiet + 1;
    if (quiet) continue;
    if (performance.now() - started > WORK_ENDS_WITHIN_MS) throw new Error(`still under way after ${WORK_ENDS_WITHIN_MS / 1_000} real seconds: ${underWay.join(", ")}`);
    if (!doRealTimersMatch) matchRealTimersToMovedClock();
    doRealTimersMatch = true;
    await new Promise((resolve) => real.setTimeout(resolve, 1));
  }
}

function nextDueBy(until) {
  let next;
  for (const timer of waiting) {
    if (timer.due <= until && (!next || timer.due < next.due || (timer.due === next.due && timer.order < next.order))) next = timer;
  }
  return next;
}

function jumpTo(at) {
  if (at <= now()) return;
  ahead += at - now();
  save();
}

function fireAsNodeDoes(timer) {
  try {
    timer.fire();
  } catch (error) {
    real.setImmediate(() => { throw error; });
  }
}

async function moveTo(until, mayCallsStayOpen) {
  await workEnds(mayCallsStayOpen);
  for (let next = nextDueBy(until); next; next = nextDueBy(until)) {
    jumpTo(next.due);
    fireAsNodeDoes(next);
    await workEnds(mayCallsStayOpen);
  }
  jumpTo(until);
}

let isMoving = false;
async function answerTo(asked) {
  const { until, mayCallsStayOpen } = JSON.parse(asked);
  if (!Number.isFinite(until)) return { failed: `no such time: ${until}` };
  if (isMoving) return { failed: "another move is under way" };
  isMoving = true;
  try {
    await moveTo(until, mayCallsStayOpen);
    return { reached: now() };
  } catch (error) {
    return { failed: error.message };
  } finally {
    matchRealTimersToMovedClock();
    isMoving = false;
  }
}

const door = createServer({ allowHalfOpen: true }, (socket) => {
  let asked = "";
  socket.on("error", () => {});
  socket.on("data", (chunk) => { asked += chunk; });
  socket.on("end", async () => socket.end(JSON.stringify(await answerTo(asked))));
});

function save() {
  const line = `${JSON.stringify({ port: door.address().port, ahead }).padEnd(SAVED_LENGTH)}\n`;
  writeSync(saved, line + line, 0);
}

await new Promise((resolve) => door.listen(0, "127.0.0.1", resolve));
const saved = openSync(file, existsSync(file) ? "r+" : "w"), SAVED_LENGTH = 64;
door.unref();
save();
