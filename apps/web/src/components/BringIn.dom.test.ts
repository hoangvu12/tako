// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";

import { focusBringFind, type LocalFind } from "@/lib/first-run-import";
import { useBringChoice } from "./BringIn";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const find = (source: "codex" | "claudeCode", activeDays: number): LocalFind => ({
  id: `setup:${source}`, app: source, summary: "", amount: { notes: 60, skills: 0, bots: 0, memories: 0, routines: 0 }, source, lastUsed: Date.now(), score: activeDays, strong: true, activeDays,
});
const FINDS = [find("claudeCode", 20), find("codex", 6)];
const Page = () => createElement("h1", null, useBringChoice(FINDS).source?.app);

it("leads with the app the card named only until the page is closed", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const open = async () => {
    const root = createRoot(host);
    await act(async () => root.render(createElement(Page)));
    const leads = host.textContent;
    await act(async () => root.unmount());
    return leads;
  };
  focusBringFind("setup:codex");
  expect(await open()).toBe("codex");
  expect(await open()).toBe("claudeCode");
});
