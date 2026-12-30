import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import type { Action } from "@/state/store";
import { addTemplate } from "./template-add";

const broken = new Set<string>();
const told: string[] = [];
const asked: string[] = [];
const dispatch = (action: Action) => { if (action.type === "error") told.push(String(action.message)); };
const add = async (skills = ["brief", "greet"]) => {
  await addTemplate({}, dispatch, { skills });
  await vi.waitFor(() => expect(asked).toContain("/api/bots/desk/intro"));
  await new Promise((done) => setTimeout(done, 0));
};

beforeEach(() => {
  setLocale("en");
  broken.clear();
  told.length = 0;
  asked.length = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    if (path.startsWith("/api/teams/import")) return Response.json({ bots: [{ id: "desk", name: "Desk" }] });
    return broken.has(path) ? Response.json({ error: "busy" }, { status: 500 }) : Response.json({});
  });
});
afterEach(() => vi.unstubAllGlobals());

it("says which skills of an added bot stayed off and that it couldn't write first", async () => {
  broken.add("/api/bots/desk/skills/greet").add("/api/bots/desk/intro");
  await add();
  expect(told).toEqual(["Couldn't switch on greet for Desk. Try again in Desk's skills.\nDesk couldn't write its first message. Write to it to get started."]);
});

it("names a few of many skills that stayed off", async () => {
  const skills = ["one", "two", "three", "four", "five"];
  for (const skill of skills) broken.add(`/api/bots/desk/skills/${skill}`);
  await add(skills);
  expect(told).toEqual(["Couldn't switch on one, two, three, … for Desk. Try again in Desk's skills."]);
});

it("says nothing when all of it worked", async () => {
  await add();
  expect(told).toEqual([]);
});
