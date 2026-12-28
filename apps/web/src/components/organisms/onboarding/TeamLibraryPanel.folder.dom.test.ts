// @vitest-environment happy-dom
import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState } from "@/state/store";
import { TeamLibraryPanel } from "./TeamLibraryPanel";

const projectNamed = (name: string) => ({
  profile: { name, summary: "A small shop", stacks: ["TypeScript"] },
  suggestion: { manifest: { team: { members: [{ key: "dev", name: "Builder", title: "Developer", description: "", appearance: { color: "blue" } }] } }, reasons: {} },
});
let answer: (path: string) => Response;
let root: Root;

const button = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent!.trim() === name)!;
const press = (name: string) => flushSync(() => button(name).click());
const says = (text: string) => vi.waitFor(() => expect(document.body.textContent).toContain(text));
function type(folder: string) {
  const field = document.querySelector<HTMLInputElement>('input[placeholder="/path/to/your/project"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, folder);
  flushSync(() => field.dispatchEvent(new Event("input", { bubbles: true })));
}

beforeEach(() => {
  forgetAnswers();
  answer = (path) => Response.json(path.includes("/directory") ? { directory: [] } : projectNamed(path.includes("shop") ? "Shop" : "Blog"));
  vi.stubGlobal("fetch", async (path: string) => {
    return path.startsWith("/api/teams/scout") ? answer(path) : Response.json({});
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: initialState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(TeamLibraryPanel, { onClose: vi.fn(), onImported: vi.fn(), returnFocusRef: createRef<HTMLButtonElement>() }) })));
  flushSync(() => document.querySelectorAll<HTMLButtonElement>("[role=tab]")[2]!.click());
});
afterEach(() => {
  flushSync(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("suggests a team for the folder that was picked, not for one that is still being typed", async () => {
  type("/work/shop");
  press("Scout");
  await says("Shop");
  type("/work/blog");
  expect(document.body.textContent).toContain("Shop");
  press("Scout");
  await says("Blog");
  expect(document.body.textContent).not.toContain("Shop");
});

it("says why a folder could not be read, and reads it when asked again", async () => {
  answer = () => Response.json({ error: "That folder does not exist." }, { status: 400 });
  type("/work/shop");
  press("Scout");
  await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toBe("That folder does not exist."));
  answer = (path) => Response.json(path.includes("/directory") ? { directory: [] } : projectNamed("Shop"));
  press("Scout");
  await says("Shop");
  expect(document.querySelector("[role=alert]")).toBeNull();
});
