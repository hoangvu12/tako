import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { CUSTOM_SECRET_TARGET } from "../../../packages/shared/credential-request.ts";
import type { ConnectorCardData } from "../../../packages/shared/connector-card.ts";
import type { SecretRequestCardData } from "../../../packages/shared/wire.ts";
import { DATA_DIR } from "../config.ts";
import { openAppCards } from "../message-db.ts";
import { Store } from "../store.ts";
import { reopenInterruptedSignIns } from "./interrupted-sign-ins.ts";

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

function fixture() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const { threadId } = store.createBot({ name: "Postie" });
  const app = (slug: string, card: Partial<ConnectorCardData> = {}) => store.appendMessage(threadId, { role: "bot", kind: "connector", text: slug,
    connector: { slug, label: slug, description: "", status: "required", resumeKey: slug, ...card } }).id;
  const key = (target: string, card: Partial<SecretRequestCardData> = {}) => store.appendMessage(threadId, { role: "bot", kind: "secret", text: target,
    secret: { target: target as SecretRequestCardData["target"], label: target, description: "", placeholder: "", helpUrl: "", requestKey: target, ...card } }).id;
  const start = () => reopenInterruptedSignIns(store, openAppCards());
  const stored = (id: string) => store.messagesFor(threadId).find((message) => message.id === id)!;
  return { app, key, start, stored };
}

it("lets the person start an app's sign-in again when it was under way or had failed", () => {
  const { app, start, stored } = fixture();
  const waiting = app("gmail", { status: "authorizing" }), failed = app("gmail", { status: "failed", error: "The link has expired" });
  start();
  for (const id of [waiting, failed]) {
    expect(stored(id).connector?.status).toBe("required");
    expect(stored(id).connector?.error).toBeUndefined();
  }
});

it("leaves every other card as it is", () => {
  const { app, key, start, stored } = fixture();
  const ids = [app("gmail"), app("zendesk", { status: "connected" }), app("zendesk", { dismissed: true }), app("linear", { source: "mcp", status: "authorizing" }),
    key(CUSTOM_SECRET_TARGET), key("openaiApiKey"), key("retiredKey", { provided: true })];
  const before = ids.map((id) => structuredClone(stored(id)));
  start();
  expect(ids.map(stored)).toEqual(before);
});
