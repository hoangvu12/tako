// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { ComposerAttachments } from "./ComposerAttachments";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const names = ["main", "beside"] as const;
const taken: Record<string, string[]> = {};
const lit: Record<string, boolean> = {};
let roots: Root[] = [];

beforeEach(async () => {
  document.body.innerHTML = `<nav></nav><main id="main"><p></p><div></div></main><main id="beside"><p></p><div></div></main>`;
  roots = names.map((name) => createRoot(document.querySelector(`#${name} div`)!));
  await act(async () => names.forEach((name, index) => {
    taken[name] = [];
    roots[index]!.render(createElement(ComposerAttachments, {
      items: [], onAdd: () => {}, onNotice: () => {}, uploadImage: async () => null,
      onNotes: () => taken[name]!.push("notes"),
      onDraggingChange: (dragging: boolean) => { lit[name] = dragging; },
      uploadFile: async (file: File) => { taken[name]!.push(file.name); return "placed" as const; },
    }));
  }));
});
afterEach(async () => { await act(async () => roots.forEach((root) => root.unmount())); });

const drag = (type: string, over: string, file = new File(["a,b"], "leads.csv", { type: "text/csv" })) => act(async () => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { dataTransfer: { types: ["Files"], files: [file] }, relatedTarget: document.body });
  document.querySelector(over)!.dispatchEvent(event);
  await new Promise((done) => setTimeout(done));
});

it("lights up and fills only the chat the file is over", async () => {
  await drag("dragenter", "#beside p");
  expect(lit).toEqual({ main: false, beside: true });
  await drag("dragenter", "#main p");
  expect(lit).toEqual({ main: true, beside: false });
  await drag("drop", "#main p");
  expect(lit).toEqual({ main: false, beside: false });
  await vi.waitFor(() => expect(taken).toEqual({ main: ["leads.csv"], beside: [] }));
});

it("takes nothing dropped outside the chats", async () => {
  await drag("dragenter", "nav");
  await drag("drop", "nav");
  expect({ lit, taken }).toEqual({ lit: { main: false, beside: false }, taken: { main: [], beside: [] } });
});
