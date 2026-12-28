// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";
import { BotAvatar } from "./Avatar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("reads out a bot with its own picture by its name alone, as a drawn one is", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(createElement(BotAvatar, { bot: { color: "green", name: "Scout", avatarUrl: "/api/attachments/scout.png", avatarCrop: "circle" }, animated: false })));
  expect(host.querySelector("img")!.alt).toBe("Scout");
  act(() => root.unmount());
});
