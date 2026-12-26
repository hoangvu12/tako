import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { waitForExit } from "../../../apps/server/testing/cleanup.ts";

export type Cdp = Awaited<ReturnType<typeof connect>>;
type Listener = (method: string, params: any, sessionId?: string) => void;

export async function connect(url: string, answerMs = 60_000) {
  const socket = new WebSocket(url);
  const pending = new Map<number, { resolve(value: any): void; reject(error: Error): void }>();
  const listeners = new Set<Listener>();
  let next = 0;
  socket.addEventListener("message", (event) => {
    const value = JSON.parse(String(event.data));
    if (value.method) for (const listener of listeners) listener(value.method, value.params, value.sessionId);
    const waiting = pending.get(value.id);
    if (!waiting) return;
    pending.delete(value.id);
    if (value.error) waiting.reject(new Error(value.error.message)); else waiting.resolve(value.result);
  });
  socket.addEventListener("close", () => {
    for (const waiting of pending.values()) waiting.reject(new Error("Chrome closed the connection"));
    pending.clear();
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error("Chrome connection failed")), { once: true });
  });
  return {
    on(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    close() { socket.close(); },
    request(method: string, params: unknown = {}, sessionId?: string): Promise<any> {
      const id = ++next;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Chrome ${method} timed out`)); }, answerMs);
        pending.set(id, { resolve(value) { clearTimeout(timer); resolve(value); }, reject(error) { clearTimeout(timer); reject(error); } });
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    },
  };
}

/** The value of an expression in the page, awaited when it is a promise; what the page throws, this throws. */
export async function evaluateWith(request: (method: string, params: object) => Promise<any>, expression: string): Promise<any> {
  const { result, exceptionDetails } = await request("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

export interface GalleryTab {
  chrome: ChildProcess;
  request(method: string, params?: unknown): Promise<any>;
  requestBrowser(method: string, params?: unknown): Promise<any>;
  evaluate(expression: string): Promise<any>;
  on(listener: (method: string, params: any) => void): () => void;
  close(): Promise<void>;
}

/** A Linux runner has no mouse, so headless Chrome there reports no hover and no pointer. */
export const MOUSE_POINTER = "--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2";
export const NO_SCROLLBARS = "--hide-scrollbars";

/** One headless Chrome with its own profile and one tab. */
export async function openChromeTab(binary: string, profile: string, home: string, flags: readonly string[]): Promise<GalleryTab> {
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(binary, ["--headless=new", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--password-store=basic", "--use-mock-keychain", ...flags, "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], {
    env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) }, stdio: "ignore",
  });
  const stop = () => waitForExit(chrome, { signal: "SIGTERM" });
  try {
    const portFile = join(profile, "DevToolsActivePort");
    for (let tries = 0; !existsSync(portFile); tries++) {
      if (tries > 300) throw new Error("Chrome did not start");
      await new Promise((done) => setTimeout(done, 100));
    }
    const [port, endpoint] = readFileSync(portFile, "utf8").trim().split("\n");
    const cdp = await connect(`ws://127.0.0.1:${port}${endpoint}`);
    const target = await cdp.request("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.request("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    const request = (method: string, params: unknown = {}) => cdp.request(method, params, sessionId);
    await request("Page.enable");
    await request("Runtime.enable");
    return { chrome, request, requestBrowser: cdp.request, evaluate: (expression) => evaluateWith(request, expression), on: cdp.on, async close() { cdp.close(); await stop(); } };
  } catch (error) {
    await stop();
    throw error;
  }
}

/** A tab with a mouse for a pointer, reduced motion on and the app's one-time notices already seen. */
export async function openGalleryTab(binary: string, profile: string, home: string, notices: readonly string[]): Promise<GalleryTab> {
  const tab = await openChromeTab(binary, profile, home, [NO_SCROLLBARS, MOUSE_POINTER]);
  try {
    await seeNotices(tab, notices);
    await tab.request("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    return tab;
  } catch (error) {
    await tab.close();
    throw error;
  }
}

export const seeNotices = (tab: GalleryTab, notices: readonly string[]) =>
  tab.request("Page.addScriptToEvaluateOnNewDocument", { source: `try { for (const notice of ${JSON.stringify(notices)}) localStorage.setItem(notice, "1"); } catch {}` });
