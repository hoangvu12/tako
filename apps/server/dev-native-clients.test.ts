import { describe, expect, it } from "vite-plus/test";

import { nativeClientsFrom } from "./dev-native-clients.ts";

describe("a source checkout's own OAuth clients", () => {
  const file = [
    "# [account] shared",
    "TAKO_OAUTH_NOTION_CLIENT_ID=notion-id",
    "TAKO_OAUTH_NOTION_CLIENT_SECRET='notion-secret'",
    "TAKO_OAUTH_LINEAR_CLIENT_ID=\"linear-id\"",
    "TAKO_OAUTH_TODOIST_CLIENT_ID=",
    "TAKO_BREVO_API_KEY=not-a-client",
    "MONGODB_URI_PREVIEW=mongodb://x",
  ].join("\n");
  const names = ["TAKO_OAUTH_NOTION_CLIENT_ID", "TAKO_OAUTH_NOTION_CLIENT_SECRET", "TAKO_OAUTH_LINEAR_CLIENT_ID", "TAKO_OAUTH_TODOIST_CLIENT_ID"];

  // regression: the dev server read only its own environment, so every one-click sign-in said it wasn't set up
  it("takes only the client names, unquoted, and skips empty values", () => {
    expect(nativeClientsFrom(file, {}, names)).toEqual({
      TAKO_OAUTH_NOTION_CLIENT_ID: "notion-id",
      TAKO_OAUTH_NOTION_CLIENT_SECRET: "notion-secret",
      TAKO_OAUTH_LINEAR_CLIENT_ID: "linear-id",
    });
  });

  it("never overrides a value the environment already has", () => {
    expect(nativeClientsFrom(file, { TAKO_OAUTH_NOTION_CLIENT_ID: "mine" }, names)).not.toHaveProperty("TAKO_OAUTH_NOTION_CLIENT_ID");
  });

  it("lists every name the release bakes in", async () => {
    const { NATIVE_CLIENT_ENVS } = await import("../../packages/shared/native-connectors.ts");
    expect(nativeClientsFrom("TAKO_OAUTH_TRELLO_API_KEY=k", {})).toEqual(NATIVE_CLIENT_ENVS.includes("TAKO_OAUTH_TRELLO_API_KEY") ? { TAKO_OAUTH_TRELLO_API_KEY: "k" } : {});
  });
});
