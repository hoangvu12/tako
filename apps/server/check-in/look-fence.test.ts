import { expect, it } from "vite-plus/test";

import type { CheckInPart } from "../../../packages/shared/check-in.ts";
import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import type { ProviderAdapter } from "../contracts.ts";
import { createLookFence, shownStep } from "./look-fence.ts";
import { createLookNotes, type LookNotes } from "./look-notes.ts";

const BOT = { id: "tako", name: "Tako", modelSelection: { instanceId: "claude" } };

function world(part: CheckInPart) {
  const looks = createLookNotes(), answered: string[] = [];
  let notes: LookNotes | undefined;
  looks.open("helper", [], (next) => { notes = next; });
  looks.goOnWithMainBot("helper", "main-bot", false);
  const engine: Pick<ProviderAdapter, "respondToRequest" | "interruptTurn"> = {
    respondToRequest: async (_threadId, _requestId, { behavior }) => { answered.push(behavior); return behavior === "allow" ? "allowed-once" : "rejected"; },
    interruptTurn: async () => {},
  };
  const fence = createLookFence({ looks, adapter: () => engine, stale: () => false, decide: () => {}, release: () => {}, appName: (app) => app, bots: () => [BOT] });
  const asks = (tool: string, summary: string) => fence.answers({ type: "request.opened", threadId: part, requestId: "r1", requestType: "permission", tool, summary } as Extract<RuntimeEvent, { type: "request.opened" }>, BOT);
  return { fence, asks, answered, notes: () => notes };
}

it("lets a look read a web page and names its site, and refuses a command", () => {
  const { fence, asks, answered, notes } = world("helper");
  asks("WebFetch", "https://www.shop.example/refunds?order=1");
  asks("Bash", "rm notes.txt");
  fence.noteStep({ threadId: "helper", title: "read_pages", input: '{"urls":["https://air.example/rules"]}' });
  expect(answered).toEqual(["allow", "deny"]);
  expect(notes()).toMatchObject({ read: [{ kind: "app", app: "web", name: "shop.example" }, { kind: "app", app: "web", name: "air.example" }], refused: [{ app: "Tako", action: "rm notes.txt" }] });
});

it("lets only the main bot's turn change the list and the memory and write a message, and only the helper hand in", () => {
  const reached = (part: CheckInPart) => {
    const { fence } = world(part);
    return ["/api/internal/check-in/read", "/api/internal/check-in/hand-in", "/api/internal/check-in/list", "/api/internal/check-in/message", "/api/internal/memory", "/api/internal/run-command"]
      .filter((path) => !fence.refusesRoute(BOT, part, "POST", path));
  };
  expect(reached("helper")).toEqual(["/api/internal/check-in/read", "/api/internal/check-in/hand-in"]);
  expect(reached("main-bot")).toEqual(["/api/internal/check-in/read", "/api/internal/check-in/list", "/api/internal/check-in/message", "/api/internal/memory"]);
});

it("names a refused email from the person's own mailbox in words", () => {
  expect(shownStep({ kind: "message", tool: "EMAIL_SEND_MESSAGE", input: {} })).toEqual({ app: "Email", action: "send message" });
});
