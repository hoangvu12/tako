import { describe, expect, it } from "vite-plus/test";

import { appLogoAddress, siteIconUrl } from "./site-icon";

describe("an app's logo", () => {
  it("comes from this server, by the app's id", () => {
    expect(appLogoAddress("google-sheets")).toBe("/api/site-icon?app=google-sheets");
  });
});

describe("a link's site icon", () => {
  it("asks the app for a public site's icon", () => {
    expect(siteIconUrl("example.com")).toBe("/api/site-icon?domain=example.com");
  });
});
