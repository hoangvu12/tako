import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { CUSTOM_SECRET_TARGET } from "../../../packages/shared/credential-request.ts";
import type { ConnectorCardData } from "../../../packages/shared/connector-card.ts";
import type { SecretRequestCardData } from "../../../packages/shared/wire.ts";
import { DATA_DIR } from "../config.ts";
import { openAppAndKeyCards } from "../message-db.ts";
import { Store } from "../store.ts";
import { settleOldCards } from "./old-cards.ts";

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

function fixture() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const { threadId } = store.createBot({ name: "Postie" });
  const app = (slug: string, card: Partial<ConnectorCardData> = {}) => store.appendMessage(threadId, { role: "bot", kind: "connector", text: slug,
    connector: { slug, label: slug, description: "", status: "required", resumeKey: slug, ...card } }).id;
  const key = (target: string, card: Partial<SecretRequestCardData> = {}) => store.appendMessage(threadId, { role: "bot", kind: "secret", text: target,
    secret: { target: target as SecretRequestCardData["target"], label: target, description: "", placeholder: "", helpUrl: "", requestKey: target, ...card } }).id;
  const released: string[] = [];
  const start = () => settleOldCards({ store, cards: openAppAndKeyCards(), hasApp: (id) => id === "gmail" || id === "imap", releaseCardNode: (_thread, id) => { released.push(id); } });
  const stored = (id: string) => store.messagesFor(threadId).find((message) => message.id === id)!;
  return { app, key, released, start, stored };
}

it("closes a request for an app or a key that is gone and lets go of the work that waited on it", () => {
  const { app, key, released, start, stored } = fixture();
  const lost = app("zendesk", { status: "authorizing" }), oldKey = key("retiredKey");
  start();
  expect(stored(lost).connector).toMatchObject({ stopped: true });
  expect(stored(oldKey).secret).toMatchObject({ stopped: true });
  expect(released.sort()).toEqual([lost, oldKey].sort());
  start();
  expect(released).toHaveLength(2);
});

it("closes a request for IMAP, which Tako's own Email took the place of, though the app still runs", () => {
  const { app, released, start, stored } = fixture();
  const card = app("imap");
  start();
  expect(stored(card).connector).toMatchObject({ stopped: true });
  expect(released).toEqual([card]);
});

it("lets the person start an app's sign-in again when it was under way or had failed", () => {
  const { app, released, start, stored } = fixture();
  const waiting = app("gmail", { status: "authorizing" }), failed = app("gmail", { status: "failed", error: "The link has expired" });
  start();
  for (const id of [waiting, failed]) {
    expect(stored(id).connector?.status).toBe("required");
    expect(stored(id).connector?.error).toBeUndefined();
  }
  expect(released).toEqual([]);
});

it("leaves every other card as it is", () => {
  const { app, key, released, start, stored } = fixture();
  const ids = [app("gmail"), app("zendesk", { status: "connected" }), app("zendesk", { dismissed: true }), app("linear", { source: "mcp", status: "authorizing" }),
    key(CUSTOM_SECRET_TARGET), key("openaiApiKey"), key("retiredKey", { provided: true })];
  const before = ids.map((id) => structuredClone(stored(id)));
  start();
  expect(ids.map(stored)).toEqual(before);
  expect(released).toEqual([]);
});
