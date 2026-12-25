import { expect, it } from "vite-plus/test";

import { isRemoteScreenshotContention } from "./remote-desktop";

it("waits quietly while the server saves its connection settings, and shows any other refusal", () => {
  expect(isRemoteScreenshotContention({ status: 409, message: "VPS connection settings are being updated; wait for them to finish" })).toBe(true);
  expect(isRemoteScreenshotContention({ status: 409, message: "the cloud computer is gone" })).toBe(false);
});
