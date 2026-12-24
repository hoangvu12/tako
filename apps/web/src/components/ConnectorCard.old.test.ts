// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import type { Message } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { ConnectorCard } from "./ConnectorCard";

const listing = { id: "gmail", label: "Gmail", about: "", categories: [], ways: [{ kind: "sign-in", fields: [] }], actions: 1 };
vi.stubGlobal("fetch", async (input: RequestInfo | URL) => Response.json(String(input).includes("/api/connectors/apps") ? [listing] : { connected: false }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function shown(slug: string, label: string) {
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  const message: Message = { id: slug, role: "bot", kind: "connector", at: 1,
    connector: { slug, label, description: "Read messages", status: "required", resumeKey: "r1" } };
  await act(async () => root.render(createElement(ConnectorCard, { botId: "atlas", threadId: "thread", message })));
  const card = { text: host.textContent, buttons: [...host.querySelectorAll("button")].map((button) => button.textContent) };
  act(() => root.unmount());
  return card;
}

it("says an app Tako no longer has can't be connected, with nothing to press", async () => {
  setLocale("en");
  const lost = await shown("zendesk", "Zendesk");
  expect(lost.text).toContain("Tako can't connect Zendesk any more.");
  expect(lost.buttons).toEqual([]);
  expect((await shown("gmail", "Gmail")).buttons).toContain("Connect");
});
