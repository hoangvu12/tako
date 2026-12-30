// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { isStaleChunkError, loadWhenServed, reloadForStaleChunks, reloadOnceServed, watchStaleChunks } from "./stale-chunks";

const page = (entry: string) => new Response(`<script type="module" src="/assets/${entry}.js"></script>`);
const missing = () => new TypeError("Failed to fetch dynamically imported module: http://x/assets/hop-1.js");
const answers = (answer: () => Response) => vi.stubGlobal("fetch", vi.fn(async () => answer()));
const lineIsCut = () => { throw new TypeError("Failed to fetch"); };
let reload: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  document.head.innerHTML = "";
  const entry = Object.assign(document.createElement("script"), { type: "module" });
  entry.setAttribute("src", "/assets/index-1.js");
  document.head.append(entry);
  reload = vi.spyOn(window.location, "reload").mockImplementation(() => {}) as never;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const aFileFails = async () => {
  const target = new EventTarget() as Window;
  watchStaleChunks(target);
  target.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
  target.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
  await vi.advanceTimersByTimeAsync(10_000);
};

it("knows a failed lazy import from other errors", () => {
  expect(isStaleChunkError(new TypeError("Failed to fetch dynamically imported module: http://x/node_modules/.vite/deps/@hpke_core.js?v=1"))).toBe(true);
  expect(isStaleChunkError(new Error("Importing a module script failed."))).toBe(true);
  expect(isStaleChunkError(new Error("network down"))).toBe(false);
});

it("reloads once, then leaves a repeat within a minute alone", () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  let reloads = 0;
  expect(reloadForStaleChunks(storage, 1_000_000, () => reloads++)).toBe(true);
  expect(reloadForStaleChunks(storage, 1_030_000, () => reloads++)).toBe(false);
  expect(reloadForStaleChunks(storage, 1_100_000, () => reloads++)).toBe(true);
  expect(reloads).toBe(2);
});

it("keeps the page when a file can't be fetched because the server can't be reached", async () => {
  answers(lineIsCut);
  await aFileFails();
  expect(reload).not.toHaveBeenCalled();
});

it("keeps the page while a proxy answers for a server that restarts", async () => {
  answers(() => new Response("Bad gateway", { status: 502 }));
  await aFileFails();
  expect(reload).not.toHaveBeenCalled();
});

it("keeps the page when the server still has the version the page came from", async () => {
  answers(() => page("index-1"));
  await aFileFails();
  expect(reload).not.toHaveBeenCalled();
});

it("reloads once after an update, when the server has another version", async () => {
  answers(() => page("index-2"));
  await aFileFails();
  expect(reload).toHaveBeenCalledTimes(1);
});

it("loads a part that failed as soon as the server answers again", async () => {
  let cut = true;
  answers(() => cut ? lineIsCut() : page("index-1"));
  const away = vi.fn();
  const load = vi.fn(async () => { if (cut) throw missing(); return "part"; });
  const part = loadWhenServed(load, away);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(away).toHaveBeenCalledTimes(1);
  cut = false;
  await vi.advanceTimersByTimeAsync(2_000);
  await expect(part).resolves.toBe("part");
});

it("gives up on a part that keeps failing while the server answers", async () => {
  answers(() => page("index-1"));
  await expect(loadWhenServed(() => Promise.reject(missing()))).rejects.toThrow("dynamically imported");
});

it("reloads a broken page only when the server answers", async () => {
  let cut = true;
  answers(() => cut ? lineIsCut() : page("index-1"));
  void reloadOnceServed();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(reload).not.toHaveBeenCalled();
  cut = false;
  await vi.advanceTimersByTimeAsync(2_000);
  expect(reload).toHaveBeenCalledTimes(1);
});
