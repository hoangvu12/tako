import { parentPort, workerData } from "node:worker_threads";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSHandle } from "quickjs-emscripten-core";
import { inWrittenOrder } from "../../../packages/shared/design/canvas-order.ts";
import type { Design } from "../../../packages/shared/design/design.ts";
import { BLOCK_LIMITS, MAX_LIVE_CHANGE_CHARS, TOO_LONG, TOO_MUCH, type BlockJob, type BlockReply, type BlockResult, type NodeOrWholeDesign } from "./block.ts";
import { DesignEdit, NotAllowed } from "./edit.ts";
import { isKept, keptFilesOf, keptSheet } from "./kept-files.ts";
import { writtenOutNodeCount } from "./parts.ts";
import { isKeptFont } from "./web-fonts.ts";

const FILE = "block.js";
const SHOWN_LINE_CHARS = 120;
const NO_PROMISES = "Commands answer at once and nothing runs later. Write the block without await, async and promises.";
const MOST_NODES = 100_000;
const TOO_BIG = `the Design gets too big. It holds at most ${BLOCK_LIMITS.designBytes / 1024 / 1024} MB.`;

const COMMANDS = {
  Insert: (edit: DesignEdit, [parent, node, index]: unknown[]) => edit.insert(parent, node, index ?? null),
  Update: (edit: DesignEdit, [id, changes]: unknown[]) => edit.update(id, changes),
  Move: (edit: DesignEdit, [id, parent, index]: unknown[]) => edit.move(id, parent, index ?? null),
  Delete: (edit: DesignEdit, [id]: unknown[]) => edit.delete(id),
  SetVariables: (edit: DesignEdit, [values]: unknown[]) => edit.setVariables(values),
  Get: (edit: DesignEdit, [id, depth]: unknown[]) => edit.get(id ?? null, depth ?? null),
  TakeScreenshot: (edit: DesignEdit, [id]: unknown[], pictures: Set<NodeOrWholeDesign>) => void pictures.add(edit.toPicture(id ?? null)),
};

const PRELUDE = `(call, log, names, seed) => {
  const { stringify, parse } = JSON, { isFinite } = Number, text = String, Failed = Error;
  const plain = (key, value) => typeof value === "function" || (typeof value === "number" && !isFinite(value)) ? text(value) : value;
  for (const name of parse(names)) globalThis[name] = (...args) => {
    const { error, value } = parse(call(name, stringify(args, plain)));
    if (error) throw new Failed(error);
    return value;
  };
  const shown = (value) => {
    if (typeof value === "string") return value;
    try { return stringify(value, plain) ?? text(value); } catch { return text(value); }
  };
  const say = (...values) => { log(values.map(shown).join(" ")); };
  globalThis.console = { log: say, info: say, debug: say, warn: say, error: say };
  const { imul } = Math;
  let state = seed;
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  return shown;
}`;

class Said {
  #text = "";
  #cut = false;

  add(line: string): void {
    const left = BLOCK_LIMITS.outputChars - this.#text.length;
    this.#cut ||= line.length > left;
    if (left > 0) this.#text += `${line.slice(0, left)}\n`;
  }

  toString(): string {
    return `${this.#text}${this.#cut ? `(cut off after ${BLOCK_LIMITS.outputChars} characters)` : ""}`.trimEnd();
  }
}

function failure(thrown: unknown, code: string): string {
  const { name, message, stack } = (typeof thrown === "object" && thrown ? thrown : {}) as { name?: string; message?: string; stack?: string };
  const found = /block\.js:(\d+)/.exec(stack ?? "")?.[1];
  const lastRecordedLine = found && Math.min(Number(found), code.split("\n").length);
  const stopped = name === "InternalError" ? { interrupted: TOO_LONG, "out of memory": TOO_MUCH }[message ?? ""] : undefined;
  if (stopped) return `${stopped}${lastRecordedLine ? `, at line ${lastRecordedLine} or after it` : ""}.`;
  const what = message === undefined ? `the block threw ${JSON.stringify(thrown)}` : `${name && name !== "Error" ? `${name}: ` : ""}${message}`;
  const line = lastRecordedLine ? code.split("\n")[lastRecordedLine - 1]!.trim().slice(0, SHOWN_LINE_CHARS) : "";
  return `${lastRecordedLine ? `Line ${lastRecordedLine}: ` : ""}${what}${line && `\nThat line: ${line}`}${name === "SyntaxError" && /\bawait\b/.test(code) ? `\n${NO_PROMISES}` : ""}`;
}

const isPromise = (context: QuickJSContext, value: QuickJSHandle) => {
  const state = context.getPromiseState(value);
  return state.type !== "fulfilled" || !state.notAPromise;
};

async function run({ design: stored, copied, name, code, now, folder, copies, seed }: BlockJob): Promise<BlockResult> {
  const design = JSON.parse(new TextDecoder().decode(stored)) as Design;
  const edit = new DesignEdit(design, { folder, copies, uncopied: new Set() });
  const said = new Said();
  const pictures = new Set<NodeOrWholeDesign>();
  const sandbox = await newQuickJSWASMModuleFromVariant(variant);
  const runtime = sandbox.newRuntime({ memoryLimitBytes: BLOCK_LIMITS.memoryMb * 1024 * 1024 });
  const context = runtime.newContext();

  let given = 0;
  let survived: string | undefined;
  const call = context.newFunction("call", (nameHandle, argsHandle) => {
    const command = context.getString(nameHandle) as keyof typeof COMMANDS;
    const args = context.getString(argsHandle);
    try {
      given += args.length;
      if (given > BLOCK_LIMITS.designBytes) throw new NotAllowed(TOO_BIG);
      return context.newString(JSON.stringify({ value: COMMANDS[command](edit, JSON.parse(args) as unknown[], pictures) }));
    } catch (error) {
      if (!(error instanceof NotAllowed)) throw error;
      survived = `${command}: ${error.message}`;
      return context.newString(JSON.stringify({ error: survived }));
    }
  });
  const log = context.newFunction("log", (line) => said.add(context.getString(line)));
  const prelude = context.unwrapResult(context.evalCode(PRELUDE, "commands.js"));
  const shown = context.unwrapResult(context.callFunction(prelude, context.undefined, call, log, context.newString(JSON.stringify(Object.keys(COMMANDS))), context.newNumber(seed)));

  parentPort!.postMessage({ ready: true } satisfies BlockReply);
  const deadline = Date.now() + BLOCK_LIMITS.ms;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const result = context.evalCode(`(function () {${code}\n})()`, FILE);
  if (result.error) return { ok: false, error: failure(context.dump(result.error), code) };
  if (runtime.hasPendingJob() || isPromise(context, result.value)) return { ok: false, error: NO_PROMISES };
  if (context.typeof(result.value) !== "undefined") {
    const returned = context.callFunction(shown, context.undefined, result.value);
    if (returned.error) return { ok: false, error: failure(context.dump(returned.error), code) };
    said.add(`Returned: ${context.getString(returned.value)}`);
  }
  if (survived) said.add(`A command failed and the block went on: ${survived}`);
  if (!copied && !edit.changed && (name ?? design.name) === design.name) return { ok: true, said: String(said), name: design.name, revision: design.revision, pictures: [...pictures], change: null };

  const nodes = writtenOutNodeCount(design);
  if (nodes > MOST_NODES) return { ok: false, error: `With this block the Design has ${nodes} nodes, counting a Shared part each time it is placed. It holds at most ${MOST_NODES}.` };

  const { unread } = edit.chooseFonts((family) => keptSheet(folder, family));
  const needed = [...keptFilesOf(design)];
  const uncopied = { images: [...edit.images.uncopied], fontFamilies: unread, fontFiles: needed.filter((file) => isKeptFont(file) && !isKept(folder, file)) };
  if (Object.values(uncopied).some((some) => some.length)) return { ok: false, error: "It needs images or fonts that the server has no copy of yet.", uncopied };

  Object.assign(design, { name: name ?? design.name, revision: design.revision + 1, updatedAt: now });
  const bytes = new TextEncoder().encode(JSON.stringify(design));
  if (bytes.length > BLOCK_LIMITS.designBytes) return { ok: false, error: `With this block ${TOO_BIG}` };
  const screens = inWrittenOrder(design).map((id, index) => ({ id, name: design.nodes[id]!.name ?? `Screen ${index + 1}` }));
  const live = copied ? { nodes: design.nodes, screens: design.screens, parts: design.parts, variables: design.variables } : edit.change();
  const fits = JSON.stringify(live).length <= MAX_LIVE_CHANGE_CHARS;
  const change = {
    design: bytes,
    screens,
    touched: copied ? design.screens : edit.touchedScreens(),
    live: fits ? live : undefined,
    keptFiles: needed.filter((file) => isKept(folder, file)),
  };
  return { ok: true, said: String(said), name: design.name, revision: design.revision, pictures: [...pictures], change };
}

parentPort!.postMessage(await run(workerData as BlockJob) satisfies BlockReply);
