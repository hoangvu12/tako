// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { WorkspaceBackupSettings } from "./WorkspaceBackupSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const summary = { format: "tako.workspace-backup", version: 1, id: "archive-id", createdAt: "2026-09-11T00:00:00Z", appVersion: "1.0.0", files: 9, directories: 3, bytes: 1234, bots: 2, threads: 4, messages: 8, warnings: [], exclusions: [] };
let root: Root;
let answers: Record<string, (answer: Response) => void>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const open = (name: string) => [...document.querySelectorAll(`[data-panel-modal="${name}"]`)].filter((dialog) => !dialog.closest("[data-leaving]"));
const button = (name: string, label: string) => [...open(name)[0]!.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === label)!;
const chooser = () => document.querySelector<HTMLInputElement>("input[type=file]")!;
const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
const answer = async (request: "upload" | "preview", response: Response) => {
  await see(() => expect(answers[request], `${request} was asked for`).toBeDefined());
  await act(async () => answers[request]!(response));
};
const cancel = () => act(async () => { button("backup-import", "Cancel").click(); });

beforeEach(async () => {
  answers = {};
  vi.stubGlobal("fetch", async (path: string) => path.endsWith("/status") ? json({ busy: false })
    : new Promise((resolve) => { answers[path.split("/").at(-1)!] = resolve; }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(WorkspaceBackupSettings)));
  await see(() => expect(chooser().disabled).toBe(false));
  Object.defineProperty(chooser(), "files", { value: [new File(["archive"], "mine.takobackup")] });
  await act(async () => { chooser().dispatchEvent(new Event("change", { bubbles: true })); });
  const password = open("backup-import")[0]!.querySelector<HTMLInputElement>("input[type=password]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(password, "correct horse battery");
    password.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { button("backup-import", "Check this file").click(); });
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

it("asks to replace everything once the file is checked", async () => {
  await answer("upload", json({ id: "upload" }));
  await answer("preview", json({ id: "stage", summary }));
  await see(() => expect(open("backup-restore")).toHaveLength(1));
});

it("doesn't ask to replace everything when the import was closed during the check", async () => {
  await answer("upload", json({ id: "upload" }));
  await see(() => expect(answers.preview).toBeDefined());
  await cancel();
  await answer("preview", json({ id: "stage", summary }));
  await see(() => expect(chooser().disabled).toBe(false));
  expect(open("backup-restore")).toEqual([]);
});

it.each(["upload", "preview"] as const)("says nothing about a failed %s once the import is closed", async (failing) => {
  if (failing === "preview") await answer("upload", json({ id: "upload" }));
  await see(() => expect(answers[failing]).toBeDefined());
  await cancel();
  await answer(failing, json({ error: "The backup can't be read." }, 500));
  await see(() => expect(chooser().disabled).toBe(false));
  expect(document.body.textContent).not.toContain("The backup can't be read.");
});
