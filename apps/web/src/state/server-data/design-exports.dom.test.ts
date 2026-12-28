// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { DesignExport } from "../../../../../packages/shared/design/export";
import { exportDesign, forgetExportResult, useDesignExport, type ShownExport } from "./design-exports";

const EXPORTS = "/api/bots/nova/designs/ferry/exports";
let onServer: DesignExport;
let asked: string[];
let saved: string[];
let shown: ShownExport | null;
let host: HTMLElement;
let root: Root;

function Shown() {
  shown = useDesignExport("ferry");
  return null;
}
const show = (isShown: boolean) => flushSync(() => root.render(isShown ? createElement(Shown) : null));

beforeEach(() => {
  onServer = { id: "one", state: "working", done: 1, of: 3 } as DesignExport;
  asked = [];
  saved = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${new URL(String(input), "http://app").pathname}`);
    return new Response(JSON.stringify(onServer));
  });
  host = document.body.appendChild(document.createElement("div"));
  document.addEventListener("click", noteSaved);
  root = createRoot(host);
  show(true);
});
afterEach(() => {
  forgetExportResult("ferry");
  flushSync(() => root.unmount());
  host.remove();
  document.removeEventListener("click", noteSaved);
  vi.unstubAllGlobals();
});
function noteSaved(event: Event) {
  event.preventDefault();
  if (event.target instanceof HTMLAnchorElement) saved.push(`${event.target.download} from ${new URL(event.target.href, "http://app").pathname}`);
}

it("goes on after the person left the design, saves the file, and says so when the design is opened again", async () => {
  const done = exportDesign("nova", "ferry", { format: "png" });
  await vi.waitFor(() => expect(shown).toMatchObject({ state: "working", done: 1, of: 3 }));
  show(false);
  onServer = { id: "one", state: "ready", file: "Ferry.zip" } as DesignExport;
  await done;
  expect(saved).toEqual([`Ferry.zip from ${EXPORTS}/one/file`]);
  show(true);
  expect(shown).toMatchObject({ state: "saved" });
  const times = asked.length;
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(asked).toHaveLength(times);
});

it("stops asking and tells the server when it is cancelled", async () => {
  const done = exportDesign("nova", "ferry", { format: "png" });
  await vi.waitFor(() => expect(shown).toMatchObject({ state: "working", done: 1 }));
  if (shown?.state === "working") shown.cancel();
  await done;
  expect(shown).toBeNull();
  await vi.waitFor(() => expect(asked).toEqual([`POST ${EXPORTS}`, `DELETE ${EXPORTS}/one`]));
});
