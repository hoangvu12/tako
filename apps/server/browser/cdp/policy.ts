// The CDP methods Tako may send to a Chrome, per kind of session. Pages detect a CDP
// client through the Runtime domain: with Runtime enabled, V8 builds console
// previews (an Error's getters run twice per console.log), which
// deviceandbrowserinfo.com and others report as isAutomatedWithCDP (measured on
// Chrome 153). Everything here is refused before it reaches the browser.

export type SessionKind = "browser" | "page";

export interface SendFlags {
  /** A deliberate main-world evaluation: the page can observe it. */
  pageWorld?: boolean;
}

const NEVER: readonly RegExp[] = [
  /^Runtime\.enable$/,
  /^Runtime\.addBinding$/,
  /^Console\./,
  /^Debugger\./,
  /^Profiler\./,
  /^HeapProfiler\./,
  /^Tracing\./,
  /^SystemInfo\./,
  /^Network\.getAllCookies$/,
];

const ALLOWED: Record<SessionKind, ReadonlySet<string>> = {
  browser: new Set([
    "Target.getTargets",
    "Target.getTargetInfo",
    "Target.createTarget",
    "Target.attachToTarget",
    "Target.detachFromTarget",
    "Browser.close",
  ]),
  page: new Set([
    "Page.enable",
    "Page.navigate",
    "Page.reload",
    "Page.getFrameTree",
    "Page.createIsolatedWorld",
    "Page.printToPDF",
    "IO.read",
    "Runtime.evaluate",
    "Input.insertText",
    "Input.dispatchKeyEvent",
    "Input.dispatchMouseEvent",
  ]),
};

/** Why `method` may not be sent on a session of this kind, or null when it may. */
export function methodRefusal(kind: SessionKind, method: string, params: Readonly<Record<string, unknown>>, flags: SendFlags = {}): string | null {
  if (NEVER.some((pattern) => pattern.test(method))) return `${method} is never sent: it lets pages detect the automation.`;
  if (!ALLOWED[kind].has(method)) return `${method} is not on the driver's allowlist for ${kind} sessions.`;
  if (method === "Runtime.evaluate" && params.contextId === undefined && !flags.pageWorld) {
    return "Runtime.evaluate without a contextId runs in the page's own world; only an explicit page-world evaluation may do that.";
  }
  return null;
}
