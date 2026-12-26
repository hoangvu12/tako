// @vitest-environment happy-dom
import { act, createElement, type Dispatch } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { initialState, StoreProvider, useStore, type Action, type AppState, type BotAnnouncement } from "@/state/store";
import { useOwnerRecord, type OwnerRecord } from "./owner-record";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listed = {
  id: "scout", threadId: "main", name: "Scout", title: "", unread: false, color: "green",
  modelSelection: { instanceId: "fake", model: "m" }, tasks: [{ threadId: "main", title: "Main", createdAt: 1 }], deviceOffline: false, fromIndex: true,
} as unknown as BotAnnouncement;
const record = { ...listed, fromIndex: undefined, description: "Keeps the ledger", notifications: true, approvalMode: "edits", computer: "off", threadId: "elsewhere",
  tasks: [{ threadId: "main", title: "Main", createdAt: 1, approvalMode: "full" }, { threadId: "other", title: "Other", createdAt: 2 }] };

afterEach(() => { initialState.bots = []; vi.unstubAllGlobals(); });

async function open(answer: () => Response | Promise<Response>) {
  initialState.bots = [{ ...listed, messages: [] }];
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path) => {
    if (path !== "/api/bots/scout") return new Response("{}");
    asked.push(String(path));
    return answer();
  }));
  const seen: { state?: AppState; dispatch?: Dispatch<Action>; record?: OwnerRecord } = {};
  function Panel() {
    const { state, dispatch } = useStore();
    Object.assign(seen, { state, dispatch, record: useOwnerRecord(state.bots[0]) });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Panel))));
  await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
  return { asked, seen, root };
}

it("reads a listed bot's settings from its Owner when it opens, and a later Index row keeps them", async () => {
  const { asked, seen, root } = await open(() => new Response(JSON.stringify({ bot: record })));
  expect(asked).toEqual(["/api/bots/scout"]);
  expect(seen.record).toBe("here");
  expect(seen.state!.bots[0]).toMatchObject({ description: "Keeps the ledger", approvalMode: "edits", computer: "off", threadId: "main" });
  expect(seen.state!.bots[0]!.tasks).toEqual([{ threadId: "main", title: "Main", createdAt: 1, approvalMode: "full" }]);

  act(() => seen.dispatch!({ type: "botPatched", bot: { ...listed, name: "Ranger", unread: true, tasks: [{ threadId: "main", title: "Plans", createdAt: 1 }] } }));
  expect(seen.state!.bots[0]).toMatchObject({ name: "Ranger", unread: true, description: "Keeps the ledger", approvalMode: "edits", computer: "off" });
  expect(seen.state!.bots[0]!.tasks).toEqual([{ threadId: "main", title: "Plans", createdAt: 1, approvalMode: "full" }]);
  expect(seen.record).toBe("here");
  expect(asked).toHaveLength(1);
  act(() => root.unmount());
});

it("keeps the settings on screen while the whole list is read again, and then shows what the Owner says now", async () => {
  let answer = () => Promise.resolve(new Response(JSON.stringify({ bot: record })));
  const { asked, seen, root } = await open(() => answer());
  const secondAnswer = Promise.withResolvers<Response>();
  answer = () => secondAnswer.promise;
  await act(async () => seen.dispatch!({ type: "hydrate", bots: [{ ...listed, name: "Ranger", messages: [] }], computerControl: {} }));
  expect(asked).toHaveLength(2);
  expect(seen.record).toBe("here");
  expect(seen.state!.bots[0]).toMatchObject({ name: "Ranger", description: "Keeps the ledger", approvalMode: "edits", computer: "off" });

  await act(async () => secondAnswer.resolve(new Response(JSON.stringify({ bot: { ...record, name: "Ranger", description: "Counts the stock" } }))));
  await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
  expect(seen.record).toBe("here");
  expect(seen.state!.bots[0]).toMatchObject({ name: "Ranger", description: "Counts the stock" });
  expect(asked).toHaveLength(2);
  act(() => root.unmount());
});

it("says the settings can't be read while the Owner does not answer", async () => {
  const { seen, root } = await open(() => new Response(JSON.stringify({ error: "Laptop C is offline." }), { status: 503 }));
  expect(seen.record).toBe("unreachable");
  expect(seen.state!.bots[0]).not.toHaveProperty("description");
  act(() => root.unmount());
});
