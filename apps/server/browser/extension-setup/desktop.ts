import { setTimeout as sleep } from "node:timers/promises";

import type { DesktopSession } from "../../computers/device-control/desktop-session.ts";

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

export interface Query {
  role?: string;
  native_id?: string;
  /** 0 for all; agent-desktop answers with the first fifty otherwise. */
  limit?: number;
}

export class DesktopRefusal extends Error {}

export function ignoreRefusal(error: unknown): null {
  if (error instanceof DesktopRefusal) return null;
  throw error;
}

type Answer = { ok: true; data: unknown } | { ok: false; error: { message: string } };

/** agent-desktop's "headed" commands take the front window; the others leave it where it is. */
export class Desktop {
  readonly #session: DesktopSession;
  readonly #signal: AbortSignal;

  constructor(session: DesktopSession, signal: AbortSignal) {
    this.#session = session;
    this.#signal = signal;
  }

  async #run<Data>(command: string, args: Record<string, unknown> = {}, headed = false): Promise<Data> {
    const { content: [said] } = await this.#session.call({ name: `desktop_${command}`, arguments: args, headed }, this.#signal);
    const answer = JSON.parse((said as { text: string }).text) as Answer;
    if (!answer.ok) throw new DesktopRefusal(`${command} ${JSON.stringify(args)}: ${answer.error.message}`);
    return answer.data as Data;
  }

  windows(): Promise<DesktopWindow[]> {
    return this.#run("list_windows");
  }

  async front(): Promise<DesktopWindow | null> {
    return (await this.windows()).find((window) => window.is_focused) ?? null;
  }

  async launch(program: string, ...args: string[]): Promise<void> {
    await this.#run("launch", { app: program, args, timeout: LAUNCH_MS }).catch(ignoreRefusal);
  }

  async find(window: string, query: Query): Promise<DesktopElement[]> {
    return (await this.#run<{ matches: DesktopElement[] }>("find", { window_id: window, ...query })).matches;
  }

  async findInside(element: string, query: Query): Promise<DesktopElement[]> {
    return (await this.#run<{ matches: DesktopElement[] }>("find", { root: element, ...query })).matches;
  }

  async setValue(element: string, value: string): Promise<void> {
    await this.#run("set_value", { ref_id: element, value });
  }

  async check(element: string): Promise<void> {
    await this.#run("check", { ref_id: element });
  }

  async click(element: string): Promise<void> {
    await this.#run("click", { ref_id: element });
  }

  async pressHeaded(window: string, combo: string): Promise<void> {
    await this.#run("press", { combo, window_id: window }, true);
  }

  /** Not when the person went to a window of their own meanwhile. */
  async giveFrontBack(front: DesktopWindow | null, ours: string): Promise<void> {
    if (!front) return;
    const now = await this.front();
    if (now && now.id !== ours) return;
    await this.#run("focus_window", { window_id: front.id }, true).catch(ignoreRefusal);
  }
}

export async function waitFor<Found>(look: () => Found | null | Promise<Found | null>, ms: number): Promise<Found | null> {
  for (const until = Date.now() + ms; ;) {
    const found = await look();
    if (found !== null || Date.now() > until) return found;
    await sleep(LOOK_AGAIN_MS);
  }
}
