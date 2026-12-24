import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const LONGEST_COMMAND_MS = 45_000;
const LOOK_AGAIN_MS = 150;
/** agent-desktop would watch ten seconds for a new window to take the front, also one that opened behind the others. */
const LAUNCH_MS = 2_000;

export interface DesktopWindow {
  id: string;
  title: string;
  app_name: string;
  is_focused: boolean;
}

export interface DesktopElement {
  ref_id: string | null;
  role: string;
  name?: string;
  value?: string | null;
  states: string[];
  path: string[];
}

export class DesktopRefusal extends Error {
  readonly code: string;

  constructor(command: string, error: { code: string; message: string }) {
    super(`${command}: ${error.message}`);
    this.code = error.code;
  }
}

export function ignoreRefusal(error: unknown): null {
  if (error instanceof DesktopRefusal) return null;
  throw error;
}

type Answer = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string } };

/** agent-desktop's "headed" commands take the front window; the others leave it where it is. */
export class Desktop {
  readonly #program: string;
  readonly #env: NodeJS.ProcessEnv;

  constructor(program: string, env: NodeJS.ProcessEnv = process.env) {
    this.#program = program;
    this.#env = env;
  }

  async #run<Data>(...args: string[]): Promise<Data> {
    const output = await new Promise<string>((resolve, reject) => {
      execFile(this.#program, args, { env: this.#env, encoding: "utf8", timeout: LONGEST_COMMAND_MS, windowsHide: true }, (error, stdout) => (stdout ? resolve(stdout) : reject(error ?? new Error(`agent-desktop ${args[0]} said nothing`))));
    });
    const answer = JSON.parse(output) as Answer;
    if (!answer.ok) throw new DesktopRefusal(args.join(" "), answer.error);
    return answer.data as Data;
  }

  windows(): Promise<DesktopWindow[]> {
    return this.#run("list-windows");
  }

  async launch(program: string, ...args: string[]): Promise<void> {
    await this.#run("launch", program, `--timeout=${LAUNCH_MS}`, ...args.map((arg) => `--arg=${arg}`));
  }

  async find(window: string, ...query: string[]): Promise<DesktopElement[]> {
    return (await this.#run<{ matches: DesktopElement[] }>("find", "--window-id", window, ...query)).matches;
  }

  async findInside(element: string, role: string): Promise<DesktopElement[]> {
    return (await this.#run<{ matches: DesktopElement[] }>("find", "--root", element, "--role", role)).matches;
  }

  async setValue(element: string, value: string): Promise<void> {
    await this.#run("set-value", element, value);
  }

  async check(element: string): Promise<void> {
    await this.#run("check", element);
  }

  async click(element: string): Promise<void> {
    await this.#run("click", element);
  }

  async pressHeaded(window: string, keys: string): Promise<void> {
    await this.#run("--headed", "press", keys, "--window-id", window);
  }

  async focusHeaded(window: string): Promise<void> {
    await this.#run("--headed", "focus-window", "--window-id", window);
  }
}

export async function waitFor<Found>(look: () => Found | null | Promise<Found | null>, ms: number): Promise<Found | null> {
  for (const until = Date.now() + ms; ;) {
    const found = await look();
    if (found !== null || Date.now() > until) return found;
    await sleep(LOOK_AGAIN_MS);
  }
}
