import { expect, it } from "vite-plus/test";
import { onThisNetwork } from "./openai-compat.ts";

it("treats fd00::/8 ULA as this network", () => {
  expect(onThisNetwork("http://[fd00::1]/v1")).toBe(true);
  expect(onThisNetwork("http://[fdab:1234::1]/v1")).toBe(true);
});

it("does NOT treat fc00::/8 reserved as this network", () => {
  expect(onThisNetwork("http://[fc00::1]/v1")).toBe(false);
  expect(onThisNetwork("http://[fcab:1234::1]/v1")).toBe(false);
});

it("treats loopback and .local as this network", () => {
  expect(onThisNetwork("http://127.0.0.1/v1")).toBe(true);
  expect(onThisNetwork("http://[::1]/v1")).toBe(true);
  expect(onThisNetwork("http://lm-studio.local/v1")).toBe(true);
});

it("treats invalid URL as not this network", () => {
  expect(onThisNetwork("not-a-url")).toBe(false);
});
