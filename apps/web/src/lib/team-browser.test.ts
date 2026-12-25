import { describe, expect, it } from "vite-plus/test";

import { withBrowserScope } from "./team-browser";

describe("which browser a view of a bot names", () => {
  it("adds the conversation to a view's address, leaving an address unchanged when there is nothing to add", () => {
    expect(withBrowserScope("/api/bots/scout/browser/action", {})).toBe("/api/bots/scout/browser/action");
    expect(withBrowserScope("/api/bots/scout/browser/action", { threadId: "ada-chat" })).toBe("/api/bots/scout/browser/action?threadId=ada-chat");
    expect(withBrowserScope("?resume=v1", { threadId: "ada-chat" })).toBe("?resume=v1&threadId=ada-chat");
  });
});
