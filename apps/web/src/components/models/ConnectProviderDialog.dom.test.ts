// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const fixture = vi.hoisted(() => ({ listModels: vi.fn(), connectProvider: vi.fn() }));
vi.mock("@/lib/model-providers", async (original) => ({ ...await original<typeof import("@/lib/model-providers")>(), ...fixture }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: { instances: [], config: {} }, dispatch: vi.fn(), refreshInstances: vi.fn() }),
}));

const { ConnectProviderDialog } = await import("./ConnectProviderDialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const groq = { id: "groq", label: "Groq", section: "fast", wire: "openai", baseUrl: "", listModels: "openai", offered: true, modelCount: 3, connected: [] } as unknown as ComponentProps<typeof ConnectProviderDialog>["provider"];
let root: Root;
const field = () => document.querySelector<HTMLInputElement>("[data-connect-key]")!;
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
  field().dispatchEvent(new Event("input", { bubbles: true }));
});

beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(ConnectProviderDialog, { provider: groq, place: "computer", onClose: vi.fn() })));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

it("shows nothing about a key that was changed while it was being checked", async () => {
  let answer!: (result: unknown) => void;
  fixture.listModels.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  await type("gsk_first");
  await act(async () => { document.querySelector<HTMLButtonElement>("[data-connect-check]")!.click(); });
  await type("gsk_second");
  await act(async () => answer({ ok: true, models: [], source: "provider", result: "no_credit" }));
  expect(document.querySelector("[data-connect-check-result]")).toBeNull();
  fixture.listModels.mockResolvedValueOnce({ ok: true, models: [], source: "provider", result: "no_credit" });
  await act(async () => { document.querySelector<HTMLButtonElement>("[data-connect-check]")!.click(); });
  expect(document.querySelector("[data-connect-check-result]"), "the new key's own check still shows").not.toBeNull();
});
