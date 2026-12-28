export const BACKGROUND_HEADER = "x-tako-background";
export const BACKGROUND_HEADERS: Record<string, string> = { [BACKGROUND_HEADER]: "1" };
export const CLOUD_POWER_HEADER = "x-tako-cloud-power";
const WAKE_PATH = "/api/cloud/wake";
export type PageWakeIntent = "type" | "click";
export const IDLE_PAGE_MS = 10 * 60_000;

type Listener = (asleep: boolean) => void;
const listeners = new Set<Listener>();
let asleep = false, waking = false, sendsHeld = 0;
let detach: (() => void) | null = null;
let lastActive = Date.now();
const now = () => Date.now();

export function noteCloudPageActivity(at = now()): void {
  lastActive = at;
}

if (typeof globalThis.window?.addEventListener === "function" && typeof globalThis.document?.addEventListener === "function") {
  for (const name of ["keydown", "pointerdown", "touchstart"]) window.addEventListener(name, () => noteCloudPageActivity(), { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") noteCloudPageActivity(); });
}
const wakingListeners = new Set<Listener>();

export function cloudAsleep(): boolean {
  return asleep;
}

export function onCloudPower(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function cloudWaking(): boolean {
  return waking || sendsHeld > 0;
}

export function cloudSendWaiting(): boolean {
  return sendsHeld > 0;
}

export function holdCloudWaking(): () => void {
  sendsHeld++;
  notifyWaking();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    sendsHeld--;
    notifyWaking();
  };
}

function notifyWaking() {
  for (const listener of wakingListeners) listener(cloudWaking());
}

export function onCloudWaking(listener: Listener): () => void {
  wakingListeners.add(listener);
  return () => { wakingListeners.delete(listener); };
}

function setWaking(next: boolean) {
  if (waking === next) return;
  waking = next;
  notifyWaking();
}

function set(next: boolean) {
  if (asleep === next) return;
  asleep = next;
  for (const listener of listeners) listener(next);
}

export function markCloudAwake(intent: PageWakeIntent = "click"): void {
  if (!asleep) return;
  setWaking(true);
  void fetch(WAKE_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ intent }) })
    .catch(() => {}).finally(() => setWaking(false));
  detach?.();
  detach = null;
  set(false);
}

export function noteCloudAwake(): void {
  if (!asleep) return;
  detach?.();
  detach = null;
  set(false);
}

export function markCloudAsleep(
  target: Pick<Window, "addEventListener" | "removeEventListener"> | undefined = globalThis.window,
  visibility: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState"> | undefined = globalThis.document,
): void {
  if (asleep) return;
  set(true);
  if (visibility?.visibilityState !== "hidden" && now() - lastActive < IDLE_PAGE_MS) {
    markCloudAwake("click");
    return;
  }
  const typed = () => markCloudAwake("type"), clicked = () => markCloudAwake("click");
  const shown = () => { if (visibility?.visibilityState !== "hidden") markCloudAwake("click"); };
  const events = [["keydown", typed], ["pointerdown", clicked], ["touchstart", clicked]] as const;
  for (const [name, wake] of events) target?.addEventListener(name, wake, { capture: true });
  visibility?.addEventListener("visibilitychange", shown);
  detach = () => {
    for (const [name, wake] of events) target?.removeEventListener(name, wake, { capture: true });
    visibility?.removeEventListener("visibilitychange", shown);
  };
}

export function pageHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

export function pageShown(signal?: AbortSignal): Promise<void> {
  if (!pageHidden()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => { document.removeEventListener("visibilitychange", check); signal?.removeEventListener("abort", abort); };
    const check = () => { if (!pageHidden()) { done(); resolve(); } };
    const abort = () => { done(); reject(signal?.reason ?? new DOMException("The request was aborted.", "AbortError")); };
    if (signal?.aborted) { abort(); return; }
    document.addEventListener("visibilitychange", check);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export function wakingAnswer(response: Pick<Response, "status" | "headers">): boolean {
  return response.status === 503 && (response.headers.get(CLOUD_POWER_HEADER) === "waking" || response.headers.has("retry-after"));
}

export function asleepAnswer(response: Pick<Response, "status" | "headers">): boolean {
  return response.status === 503 && response.headers.get(CLOUD_POWER_HEADER) === "asleep";
}

export function sleepingFrame(frame: { kind: string; state?: unknown }): boolean {
  return frame.kind === "power" && frame.state === "sleeping";
}

export function resetCloudPowerForTests(): void {
  detach?.();
  detach = null;
  asleep = false;
  waking = false;
  lastActive = 0;
  sendsHeld = 0;
  listeners.clear();
  wakingListeners.clear();
}
