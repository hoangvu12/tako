// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { DiagnosticsRow } from "./DiagnosticsRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const FOLDER = "C:\\Users\\Ash\\AppData\\Roaming\\Dusk Bot\\logs";

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as { duskDesktop?: unknown }).duskDesktop;
});
async function render() { await act(async () => root.render(createElement(DiagnosticsRow))); }
const button = (label: string) => [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === label);
async function click(label: string) {
  await act(async () => button(label)!.click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it("opens this computer's logs folder and says where it is; export still removes secrets", async () => {
  const openLogsFolder = vi.fn().mockResolvedValue({ folder: FOLDER, opened: true });
  (window as { duskDesktop?: unknown }).duskDesktop = { openLogsFolder, exportDiagnostics: vi.fn() };
  await render();
  expect(host.querySelector("[data-logs-help]")!.textContent).toBe("Logs stay on this computer. Export diagnostics saves their most recent part with keys, passwords and sign-ins removed, ready to send to support.");
  await click("Open logs folder");
  expect(openLogsFolder).toHaveBeenCalledExactlyOnceWith();
  expect(host.querySelector("[data-logs-folder]")!.textContent).toBe(`Logs are in ${FOLDER}.`);
  expect(button("Export diagnostics…")).toBeDefined();
});

it("when the folder cannot be opened, says where it is instead", async () => {
  (window as { duskDesktop?: unknown }).duskDesktop = { openLogsFolder: vi.fn().mockResolvedValue({ folder: FOLDER, opened: false, error: "Failed to open path" }), exportDiagnostics: vi.fn() };
  await render();
  await click("Open logs folder");
  expect(host.querySelector("[role=alert]")!.textContent).toBe(`Could not open the logs folder. It is ${FOLDER}.`);
});

it("on a server's page (no desktop bridge) offers no buttons that do nothing, and says where logs are kept", async () => {
  (window as { duskDesktop?: unknown }).duskDesktop = { platform: "win32" };
  await render();
  expect(host.querySelectorAll("button")).toHaveLength(0);
  expect(host.querySelector("[data-logs-help]")!.textContent).toContain("To open or export this computer's, use settings in the desktop app on it.");
});
