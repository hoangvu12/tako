import { createElement, type Dispatch } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { initialState, MESSAGE_PAGE_SIZE, StoreProvider, useStore, type Action, type BotAnnouncement } from "./store";

const SNAPSHOT = `/api/bots?messages=${MESSAGE_PAGE_SIZE}`;

const bot: BotAnnouncement = {
  id: "bot", threadId: "thread", name: "Fixture", title: "", description: "",
  notifications: true, unread: false, color: "green",
  modelSelection: { instanceId: "fake", model: "saved" },
  tasks: [{ threadId: "thread", title: "Thread", createdAt: 1 }],
};
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const deferred = () => {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
};
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

// Server rendering avoids mounting live event effects; every HTTP request is an offline fixture.
function mount(request: typeof fetch) {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("window", {});
  let dispatch!: Dispatch<Action>;
  function Capture() { dispatch = useStore().dispatch; return null; }
  renderToStaticMarkup(createElement(StoreProvider, null, createElement(Capture)));
  return {
    profile: () => dispatch({ type: "updateBot", botId: "bot", patch: { title: "Updated" } }),
    update: () => dispatch({ type: "updateTask", botId: "bot", threadId: "thread", patch: { modelSelection: { instanceId: "codex", model: "other-model" } } }),
    move: () => dispatch({ type: "updateTask", botId: "bot", threadId: "thread", patch: { projectId: null } }),
    send: () => dispatch({ type: "send", botId: "bot", threadId: "thread", text: "Continue" }),
  };
}
afterEach(() => { initialState.bots = []; vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("thread setting save recovery", () => {
  it("does not let a successful queued folder move mask a failed model save", async () => {
    const firstWrite = deferred();
    const secondWrite = deferred();
    let writes = 0;
    const requests = vi.fn<typeof fetch>(async (path) => {
      if (path === "/api/bots/bot/tasks/thread") return ++writes === 1 ? firstWrite.promise : secondWrite.promise;
      return response({});
    });
    const controls = mount(requests);
    controls.update();
    controls.move();
    controls.send();
    firstWrite.resolve(response({ error: "Model save failed" }, 500));
    await flush();
    expect(writes).toBe(2);
    secondWrite.resolve(response({ bot }));
    await flush();
    expect(requests.mock.calls.some(([path]) => path === "/api/bots/bot/messages")).toBe(false);
    controls.send();
    await flush();
    expect(requests).toHaveBeenLastCalledWith("/api/bots/bot/messages", expect.objectContaining({ method: "POST" }));
  });

  it("does not revive a failed send that was waiting on a slower profile save", async () => {
    initialState.bots = [{ ...bot, messages: [] }];
    const profileSave = deferred();
    const reconciled = deferred();
    const requests = vi.fn<typeof fetch>(async (path) => {
      if (path === "/api/bots/bot") return profileSave.promise;
      if (path === "/api/bots/bot/tasks/thread") return response({ error: "Save failed" }, 500);
      if (path === SNAPSHOT) return reconciled.promise;
      return response({});
    });
    const controls = mount(requests);
    controls.profile();
    controls.update();
    controls.send();
    await flush();
    expect(requests.mock.calls.some(([path]) => path === "/api/bots/bot")).toBe(true);
    reconciled.resolve(response({ bots: [bot] }));
    await flush();
    profileSave.resolve(response({ bot }));
    await flush();
    expect(requests.mock.calls.some(([path]) => path === "/api/bots/bot/messages")).toBe(false);
    controls.send();
    await flush();
    expect(requests).toHaveBeenLastCalledWith("/api/bots/bot/messages", expect.objectContaining({ method: "POST" }));
  });

  it("blocks an immediate send, then permits a new send after authoritative reconciliation", async () => {
    const reconcile = deferred();
    const requests = vi.fn<typeof fetch>(async (path) => {
      if (path === "/api/bots/bot/tasks/thread") return response({ error: "Save failed" }, 500);
      if (path === SNAPSHOT) return reconcile.promise;
      return response({});
    });
    const controls = mount(requests);
    controls.update();
    controls.send();
    await flush();
    expect(requests.mock.calls.map(([path]) => path)).toEqual(["/api/bots/bot/tasks/thread", SNAPSHOT]);
    reconcile.resolve(response({ bots: [bot] }));
    await flush();
    expect(requests).toHaveBeenCalledTimes(2);
    controls.send();
    await flush();
    expect(requests).toHaveBeenLastCalledWith("/api/bots/bot/messages", expect.objectContaining({ method: "POST" }));
  });

  it("stays blocked while reconciliation is unreachable", async () => {
    const requests = vi.fn<typeof fetch>(async (path) => path === SNAPSHOT
      ? response({ error: "Offline" }, 503)
      : response({ error: "Save failed" }, 500));
    const controls = mount(requests);
    controls.update();
    await flush();
    controls.send();
    await flush();
    expect(requests.mock.calls.map(([path]) => path)).toEqual(["/api/bots/bot/tasks/thread", SNAPSHOT]);
  });

  it("lets the chat send again once the server is back, with nothing saved again", async () => {
    let online = false;
    const requests = vi.fn<typeof fetch>(async (path) => {
      if (path === "/api/bots/bot/tasks/thread") return response({ error: "Save failed" }, 500);
      if (path === SNAPSHOT) return online ? response({ bots: [bot] }) : response({ error: "Offline" }, 503);
      return response({});
    });
    const controls = mount(requests);
    controls.update();
    await flush();
    online = true;
    await vi.advanceTimersByTimeAsync(60_000);
    controls.send();
    await flush();
    expect(requests).toHaveBeenLastCalledWith("/api/bots/bot/messages", expect.objectContaining({ method: "POST" }));
  });

  it.each([
    { answer: "refuses", snapshot: () => response({ error: "Not allowed" }, 403) },
    { answer: "makes no sense", snapshot: () => response({}) },
  ])("asks for the bots once when the server's answer $answer", async ({ snapshot }) => {
    let asked = 0;
    const controls = mount(vi.fn<typeof fetch>(async (path) => {
      if (path !== SNAPSHOT) return response({ error: "Save failed" }, 500);
      asked++;
      return snapshot();
    }));
    controls.update();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(asked).toBe(1);
  });

  it("asks less and less often while the server stays away", async () => {
    let asked = 0;
    const controls = mount(vi.fn<typeof fetch>(async (path) => {
      if (path === SNAPSHOT) { asked++; throw new TypeError("Failed to fetch"); }
      return response({ error: "Save failed" }, 500);
    }));
    controls.update();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(asked).toBeGreaterThan(2);
    expect(asked).toBeLessThan(25);
  });

  it("lets a send reach the server, which says so, when the bot is gone", async () => {
    const posted: string[] = [];
    const controls = mount(vi.fn<typeof fetch>(async (path, init) => {
      if (path === SNAPSHOT) return response({ bots: [] });
      if (path === "/api/bots/bot/messages") { posted.push(JSON.parse(String(init?.body)).text); return response({ error: "No such bot" }, 404); }
      return response({ error: "Save failed" }, 500);
    }));
    controls.update();
    await flush();
    controls.send();
    await flush();
    expect(posted).toEqual(["Continue"]);
  });

  it("does not let an old reconciliation clear a newer write", async () => {
    const reconcile = deferred();
    const nextWrite = deferred();
    let writes = 0;
    const requests = vi.fn<typeof fetch>(async (path) => {
      if (path === SNAPSHOT) return reconcile.promise;
      if (path === "/api/bots/bot/tasks/thread") return ++writes === 1
        ? response({ error: "Save failed" }, 500) : nextWrite.promise;
      return response({});
    });
    const controls = mount(requests);
    controls.update();
    await flush();
    controls.update();
    await flush();
    reconcile.resolve(response({ bots: [bot] }));
    await flush();
    controls.send();
    await flush();
    expect(requests.mock.calls.some(([path]) => path === "/api/bots/bot/messages")).toBe(false);
    nextWrite.resolve(response({ bot }));
    await flush();
    expect(requests.mock.calls.some(([path]) => path === "/api/bots/bot/messages")).toBe(false);
    controls.send();
    await flush();
    expect(requests).toHaveBeenLastCalledWith("/api/bots/bot/messages", expect.objectContaining({ method: "POST" }));
  });
});
