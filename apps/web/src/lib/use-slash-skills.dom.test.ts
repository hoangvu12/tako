// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "./live-events";
import { useSlashSkills } from "./use-slash-skills";
import type { SkillsOwner } from "@/state/server-data/bot-skills";
import { forgetAnswers } from "@/state/server-data/kept-answers";

const NOVA: SkillsOwner = { id: "nova", modelSelection: { instanceId: "claude", model: "m" } };
let bot: SkillsOwner;
let asked: string[], names: string[], root: Root, screen: HTMLElement;

function Menu({ typed, model = "claude" }: { typed: boolean; model?: string }) {
  const owner = { ...bot, modelSelection: { ...bot.modelSelection, instanceId: model } };
  return useSlashSkills(owner, "chat", { isWanted: typed, isTyping: false }).skills.map(({ name }) => name).join(", ");
}
const type = (typed: boolean, model?: string) => flushSync(() => root.render(createElement(Menu, { typed, model })));

beforeEach(() => {
  [asked, names] = [[], ["travel"]];
  bot = NOVA;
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

it("shows only what fits the AI the bot is on, whatever answer comes last", async () => {
  const held: { reply(...names: string[]): void }[] = [];
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => held.push({ reply: (...given) => resolve(new Response(JSON.stringify({ skills: given.map((name) => ({ name, description: "", enabled: true })) }))) })));
  const seen = new Set<string>();
  const watching = new MutationObserver(() => seen.add(screen.textContent!));
  watching.observe(screen, { childList: true, characterData: true, subtree: true });
  type(true, "claude");
  type(true, "codex");
  await vi.waitFor(() => expect(held.length).toBeGreaterThan(0));
  held[0]!.reply("of claude");
  await vi.waitFor(() => expect(held).toHaveLength(2));
  held[1]!.reply("of codex");
  await vi.waitFor(() => expect(screen.textContent).toBe("of codex"));
  expect([...seen]).not.toContain("of claude");

  seen.clear();
  type(true, "pi");
  await vi.waitFor(() => expect(held).toHaveLength(3));
  type(true, "codex");
  held[2]!.reply("of pi");
  await vi.waitFor(() => expect(held).toHaveLength(4));
  held[3]!.reply("of codex", "newer");
  await vi.waitFor(() => expect(screen.textContent).toBe("of codex, newer"));
  expect([...seen]).not.toContain("of pi");
  watching.disconnect();
});

it("asks again at the next / after the AI app's own skills were switched off", async () => {
  type(true);
  await vi.waitFor(() => expect(screen.textContent).toBe("travel"));
  type(false);
  names = [];
  bot = { ...bot, engineSkills: false };
  type(true);
  await vi.waitFor(() => expect(screen.textContent).toBe(""));
});

it("asks again at the next / after the bot was given another folder to work in", async () => {
  type(true);
  await vi.waitFor(() => expect(screen.textContent).toBe("travel"));
  type(false);
  names = ["deploy"];
  bot = { ...bot, cwd: "/work/shop" };
  type(true);
  await vi.waitFor(() => expect(screen.textContent).toBe("deploy"));
});
