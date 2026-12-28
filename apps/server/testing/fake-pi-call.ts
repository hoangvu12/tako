import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

type Frame = Record<string, unknown>;
type Hook = (event?: Frame, context?: { ui: typeof ui }) => unknown;
interface Tool { name: string; label: string; execute(id: string, args: unknown, signal: undefined, update: undefined, context: { ui: typeof ui }): Promise<{ content: Array<{ text?: string }> }> }

const NATIVE = ["read", "bash", "edit", "write"];
const tools = new Map<string, Tool>(), hooks = new Map<string, Hook[]>();
const answers = new Map<string, (isAllowed: boolean) => void>();
let active = [...NATIVE], asked = 0;
let write = (_frame: Frame) => {};

const ui = {
  confirm: (title: string, message: string) => new Promise<boolean>((resolve) => {
    const id = `ask-${++asked}`;
    answers.set(id, resolve);
    write({ type: "extension_ui_request", id, method: "confirm", title, message });
  }),
};
const fire = async (name: string, event?: Frame): Promise<Frame | undefined> => {
  let last: Frame | undefined;
  for (const hook of hooks.get(name) ?? []) last = (await hook(event, { ui })) as Frame | undefined ?? last;
  return last;
};

export interface PiOnCall { prompt(message: string): void; abort(): void; isStreaming(): boolean; isMute(): boolean; neverOpens(): boolean; answered(id: string, isAllowed: boolean): void }

export async function piOnCall(argv: string[], directory: string, send: (frame: Frame) => void): Promise<PiOnCall> {
  write = send;
  const { default: extend } = await import(pathToFileURL(argv[argv.lastIndexOf("-e") + 1]!).href) as { default(pi: object): Promise<void> };
  await extend({
    registerTool: (tool: Tool) => { tools.set(tool.name, tool); active.push(tool.name); },
    on: (name: string, hook: Hook) => hooks.set(name, [...hooks.get(name) ?? [], hook]),
    getActiveTools: () => active,
    setActiveTools: (names: string[]) => { active = names; },
  });
  if (existsSync(join(directory, "persons-extension")) && !argv.includes("--no-extensions")) writeFileSync(join(directory, "persons-extension-ran"), "");
  await fire("session_start");

  const file = (name: string) => join(directory, name);
  const note = (entry: Frame) => appendFileSync(file("heard.jsonl"), `${JSON.stringify({ pid: process.pid, ...entry })}\n`);
  const say = (delta: string) => send({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta } });
  let prompts = 0, streaming = false, learned = "", stop = () => {};

  const use = async (name: string, args: Frame): Promise<string> => {
    const tool = [...tools.values()].find(({ label }) => label === `tako_voice_call:${name}`), toolName = tool?.name ?? name;
    const blocked = await fire("tool_call", { toolName, input: args });
    if (blocked?.block) return note({ refused: name }), String(blocked.reason);
    note({ ran: name });
    return tool ? (await tool.execute(`call-${prompts}`, args, undefined, undefined, { ui })).content.map(({ text }) => text).join("\n") : "";
  };
  const wanted = (message: string): Array<{ name: string; args?: Frame }> => {
    if (existsSync(file("uses.json"))) return JSON.parse(readFileSync(file("uses.json"), "utf8"));
    return message.includes("keep_quiet once") && !existsSync(file("never-calls")) ? [{ name: "keep_quiet" }] : [];
  };
  const reply = async (message: string) => {
    const turn = ++prompts;
    let stopped = false;
    streaming = true;
    stop = () => { note({ stopped: message }); stopped = !existsSync(file("ignores-stop")); };
    note({ prompt: message, offered: active });
    await fire("before_agent_start");
    send({ type: "agent_start" });
    send({ type: "turn_start" });
    say("Let me see: ");
    const uses = wanted(message);
    for (const { name, args = {} } of uses) {
      const result = await use(name, args);
      if (name !== "keep_quiet") learned = result;
    }
    while (!stopped && existsSync(file("hold"))) await new Promise((resolve) => setTimeout(resolve, 5));
    if (!stopped) say(learned ? `I know "${learned}".` : `answer ${turn}`);
    const usage = { input: 12, output: 3 };
    send({ type: "turn_end", message: { stopReason: stopped ? "aborted" : "stop", usage }, usage });
    send({ type: "agent_end" });
    setTimeout(() => { streaming = false; send({ type: "agent_settled" }); }, 5);
  };
  return {
    prompt: (message) => void reply(message),
    abort: () => stop(),
    isStreaming: () => streaming,
    isMute: () => existsSync(file("mute")),
    neverOpens: () => {
      if (!existsSync(file("never-opens"))) return false;
      note({ asked: "new_session" });
      return true;
    },
    answered: (id, isAllowed) => answers.get(id)?.(isAllowed),
  };
}
