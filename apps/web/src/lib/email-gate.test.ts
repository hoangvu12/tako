import { afterEach, expect, it, vi } from "vite-plus/test";
import { emailGateDone, setEmailGateDone } from "./email-gate";

afterEach(() => vi.unstubAllGlobals());

it("preserves the local legacy onboarding flag", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) });
  expect(emailGateDone()).toBe(false);
  setEmailGateDone("submitted");
  expect(values.get("dusk-email-gate")).toBe("submitted");
  expect(emailGateDone()).toBe(true);
});

it("continues onboarding when browser storage is unavailable", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("unavailable"); }, setItem: () => { throw new Error("unavailable"); } });
  expect(emailGateDone()).toBe(false);
  expect(() => setEmailGateDone("skipped")).not.toThrow();
});
