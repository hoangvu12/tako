import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { inThreadOrder, SEND_ORDER_WAIT_MS } from "./send-order";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const later = () => {
  let settle!: (ok: boolean) => void;
  const promise = new Promise<string>((done, fail) => { settle = (ok) => (ok ? done("ok") : fail(new Error("lost"))); });
  return { promise, settle };
};
const OFFLINE = { onLine: false }, ONLINE = { onLine: true };
const send = <T,>(threadId: string, post: () => Promise<T>, network: { onLine: boolean }) => {
  vi.stubGlobal("navigator", network);
  return inThreadOrder(threadId, post);
};

describe("sends in one conversation", () => {
  it("reach the server in the order they were written when the first went out offline and is still retrying", async () => {
    const order: string[] = [];
    const first = later();
    const a = send("t1", () => { order.push("A"); return first.promise; }, OFFLINE);
    const b = send("t1", async () => { order.push("B"); return "ok"; }, ONLINE);
    const c = send("t1", async () => { order.push("C"); return "ok"; }, ONLINE);
    await Promise.resolve();
    expect(order).toEqual(["A"]);
    first.settle(true);
    await Promise.all([a, b, c]);
    expect(order).toEqual(["A", "B", "C"]);
  });

  it("go at once while the device is online", async () => {
    const order: string[] = [];
    void send("t2", () => { order.push("A"); return new Promise(() => {}); }, ONLINE);
    await send("t2", async () => { order.push("B"); return "ok"; }, ONLINE);
    expect(order).toEqual(["A", "B"]);
  });

  it("go on after an earlier send fails, and never wait on another conversation", async () => {
    const order: string[] = [];
    const first = later();
    const a = send("t3", () => { order.push("A"); return first.promise; }, OFFLINE);
    const other = send("u3", async () => { order.push("other"); return "ok"; }, OFFLINE);
    const b = send("t3", async () => { order.push("B"); return "ok"; }, ONLINE);
    await other;
    expect(order).toEqual(["A", "other"]);
    first.settle(false);
    await expect(a).rejects.toThrow("lost");
    await b;
    expect(order).toEqual(["A", "other", "B"]);
  });

  it("go anyway once an earlier offline send has been stuck for the wait", async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    void send("t4", () => { order.push("A"); return new Promise(() => {}); }, OFFLINE);
    const b = send("t4", async () => { order.push("B"); return "ok"; }, ONLINE);
    await vi.advanceTimersByTimeAsync(SEND_ORDER_WAIT_MS - 1);
    expect(order).toEqual(["A"]);
    await vi.advanceTimersByTimeAsync(1);
    await b;
    expect(order).toEqual(["A", "B"]);
  });
});
