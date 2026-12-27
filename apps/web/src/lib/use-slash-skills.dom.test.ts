// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "./live-events";
import { useSlashSkills } from "./use-slash-skills";
import { forgetAnswers } from "@/state/server-data/kept-answers";

const bot = { id: "nova", modelSelection: { instanceId: "claude", model: "m" } };
let asked: string[], names: string[], root: Root, screen: HTMLElement;

function Menu({ typed, model = "claude" }: { typed: boolean; model?: string }) {
  const owner = { ...bot, modelSelection: { ...bot.modelSelection, instanceId: model } };
  return useSlashSkills(owner, "chat", typed).map(({ name }) => name).join(", ");
}
const type = (typed: boolean, model?: string) => flushSync(() => root.render(createElement(Menu, { typed, model })));

beforeEach(() => {
  [asked, names] = [[], ["travel"]];
  forgetAnswers();
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    return new Response(JSON.stringify({ skills: names.map((name) => ({ name, description: "", enabled: true })) }));
  });
  screen = document.createElement("div");
  root = createRoot(screen);
});
afterEach(() => {
  flushSync(() => root.unmount());
  vi.unstubAllGlobals();
});

it("asks for a chat's skills at the first / and has them at once at the next", async () => {
  type(false);
  expect(asked).toEqual([]);
  type(true);
  await vi.waitFor(() => expect(screen.textContent).toBe("travel"));
  type(false);
  expect(screen.textContent).toBe("");
  type(true);
  expect(screen.textContent).toBe("travel");
  expect(asked).toEqual(["/api/bots/nova/skills?threadId=chat"]);
});

it("asks again at the next / after a skill changed or the bot moved to another AI", async () => {
  type(true);
  await vi.waitFor(() => expect(screen.textContent).toBe("travel"));
  type(false);
  names = ["travel", "written"];
  publishLiveFrame({ kind: "skills" });
  type(true);
  await vi.waitFor(() => expect(screen.textContent).toBe("travel, written"));
  names = ["travel"];
  type(true, "codex");
  expect(screen.textContent, "what it had stays until the new answer is there").toBe("travel, written");
  await vi.waitFor(() => expect(screen.textContent).toBe("travel"));
  expect(asked).toHaveLength(3);
});
