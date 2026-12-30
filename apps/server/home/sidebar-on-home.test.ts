import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { SECTION_CONTEXTS_FILE } from "../section-context.ts";
import { startSidebarOnHome } from "./sidebar-on-home.ts";

afterEach(() => rmSync(SECTION_CONTEXTS_FILE, { force: true }));

function joinHome() {
  const sent: string[][] = [];
  const triedToHandOver = vi.fn();
  startSidebarOnHome({
    link: { handle() {}, devices: () => [] }, home: { runOnHome: () => ({ sectionsAdd: async (added: string[]) => { sent.push(added); return added; } }) },
    state: () => ({ home: "home-device", isHome: false }), store: { keepSectionsIn() {} }, settings: { touch: triedToHandOver }, indexedSections: () => null,
  } as unknown as Parameters<typeof startSidebarOnHome>[0]);
  return { sent, triedToHandOver };
}

it("hands a device's saved sections to the Home it joins, and keeps a file it cannot read", async () => {
  mkdirSync(dirname(SECTION_CONTEXTS_FILE), { recursive: true });
  writeFileSync(SECTION_CONTEXTS_FILE, '{"version":1,"sections":["Work"');
  const damaged = joinHome();
  await vi.waitFor(() => expect(damaged.triedToHandOver).toHaveBeenCalled());
  await new Promise((resolve) => setImmediate(resolve));
  expect(damaged.sent).toEqual([]);
  expect(readFileSync(SECTION_CONTEXTS_FILE, "utf8")).toContain("Work");

  writeFileSync(SECTION_CONTEXTS_FILE, JSON.stringify({ version: 1, sections: ["Work"], contexts: {} }));
  const readable = joinHome();
  await vi.waitFor(() => expect(existsSync(SECTION_CONTEXTS_FILE)).toBe(false));
  expect(readable.sent).toEqual([["Work"]]);
});

it("passes on a section made while the one before it is still on its way", async () => {
  const sent: string[][] = [], answers: Array<() => void> = [];
  let sections!: { addedNew(added: string[]): boolean };
  startSidebarOnHome({
    link: { handle() {}, devices: () => [] },
    home: { runOnHome: () => ({ sectionsAdd: (added: string[]) => new Promise<string[]>((resolve) => { sent.push(added); answers.push(() => resolve(added)); }) }) },
    state: () => ({ home: "home-device", isHome: false }), store: { keepSectionsIn(kept: typeof sections) { sections = kept; } }, settings: { touch() {} }, indexedSections: () => null,
  } as unknown as Parameters<typeof startSidebarOnHome>[0]);
  sections.addedNew(["Work"]);
  sections.addedNew(["Home"]);
  answers[0]!();
  await vi.waitFor(() => expect(sent).toEqual([["Work"], ["Home"]]));
});
