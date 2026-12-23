// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { trail } from "@/lib/trail";
import { SaveLogsRow } from "./SaveLogsRow";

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
async function render() { await act(async () => root.render(createElement(SaveLogsRow))); }
const button = (label: string) => [...host.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === label);
async function click(label: string) {
  await act(async () => button(label)!.click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it("writes one file and says where it is", async () => {
  const written: string[] = [];
  (window as { duskDesktop?: unknown }).duskDesktop = {
    openLogsFolder: vi.fn(),
    trail: { write: () => written.push("trail") },
    exportDiagnostics: async () => { written.push("file"); return `${FOLDER}\\logs.txt`; },
  };
  trail("ui.click", { control: "send" });
  await render();
  await click("Save logs");
  expect(host.querySelector("[role=status]")!.textContent).toBe(`Saved to ${FOLDER}\\logs.txt`);
  expect(written, "what the person just did is on disk before the file is made").toEqual(["trail", "file"]);
});

it("says so when the file could not be written", async () => {
  (window as { duskDesktop?: unknown }).duskDesktop = { exportDiagnostics: async () => { throw new Error("The logs could not be saved. Try another folder."); } };
  await render();
  await click("Save logs");
  expect(host.querySelector("[role=alert]")!.textContent).toBe("The logs could not be saved. Try another folder.");
});

it("when the folder cannot be opened, says where it is instead", async () => {
  (window as { duskDesktop?: unknown }).duskDesktop = { openLogsFolder: vi.fn().mockResolvedValue({ folder: FOLDER, opened: false, error: "Failed to open path" }), exportDiagnostics: vi.fn() };
  await render();
  await click("Open logs folder");
  expect(host.querySelector("[role=alert]")!.textContent).toBe(`Could not open the logs folder. It is ${FOLDER}.`);
});

it("is not there in a browser, where it could do nothing", async () => {
  await render();
  expect(host.textContent).toBe("");
});
