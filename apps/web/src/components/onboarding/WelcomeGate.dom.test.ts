// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { readSessionState } from "@/lib/session";
import { useWelcomeViewer } from "./WelcomeGate";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

function Welcome() {
  const viewer = useWelcomeViewer();
  return viewer && (viewer.canSave ? "the owner's welcome" : "no welcome for a guest");
}

it.each([[["admin"], "the owner's welcome"], [["client"], "no welcome for a guest"]])("shares the question who is signed in (%s) with the rest of the opening page", async (scopes, shown) => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return Response.json({ kind: "session", id: "s1", scopes });
  });
  const elsewhereOnThePage = readSessionState();
  await act(async () => root.render(createElement(Welcome)));
  await elsewhereOnThePage;
  await vi.waitFor(() => act(async () => expect(document.body.textContent).toBe(shown)));
  expect(asked).toEqual(["/api/auth/session"]);
});
