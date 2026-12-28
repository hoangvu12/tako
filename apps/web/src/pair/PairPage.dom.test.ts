// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const pair = vi.hoisted(() => vi.fn());
vi.mock("../lib/session", async original => ({ ...await original<typeof import("../lib/session")>(), pairWithCode: pair, readSessionState: vi.fn().mockResolvedValue({ kind: "unauthenticated", error: "" }) }));
vi.mock("../components/organisms/sidebar/DesktopWorkspaceSwitcher", () => ({ DesktopWorkspaceSwitcher: () => null }));
import { PAIRING_CODE_NEEDED, PairPage } from "./PairPage";

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
  pair.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("pressing Connect with no code says what is missing and sends nothing", async () => {
  await act(async () => { root.render(createElement(PairPage, { initialCode: null })); });
  const connect = [...host.querySelectorAll("button")].find((b) => b.textContent === "Connect")!;
  expect(connect.disabled).toBe(false);
  await act(async () => { connect.click(); });
  expect(host.textContent).toContain(PAIRING_CODE_NEEDED);
  expect(pair).not.toHaveBeenCalled();
});

it("a browser keeps the code a link carried in the form, and pairs only once the person presses Connect", async () => {
  pair.mockResolvedValue({ ok: false, error: "That pairing code has expired." });
  await act(async () => { root.render(createElement(PairPage, { initialCode: "ABCD-EFGH-JK23" })); });
  expect(host.querySelector<HTMLInputElement>("#pair-code")!.value).toBe("ABCD-EFGH-JK23");
  expect(pair).not.toHaveBeenCalled();
  await act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent === "Connect")!.click(); });
  expect(pair).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: "ABCD-EFGH-JK23" }));
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("That pairing code has expired.");
});
