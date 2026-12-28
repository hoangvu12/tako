import { afterEach, expect, it, vi } from "vite-plus/test";

import { localSetupImport } from "./setup-import";

afterEach(() => { vi.unstubAllGlobals(); });

it("looks only from the desktop app's own window on its own server", () => {
  vi.stubGlobal("window", { takoDesktop: { app: { ownPage: true } } });
  expect(localSetupImport()).toBe(true);
  vi.stubGlobal("window", { takoDesktop: { app: { ownPage: false } } });
  expect(localSetupImport()).toBe(false);
  vi.stubGlobal("window", {});
  expect(localSetupImport()).toBe(false);
});
