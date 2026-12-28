// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { WORKSPACE_RESTORE_MARKER } from "@/lib/workspace-backup-client";
import { OtherDeviceContext } from "@/lib/other-device";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { WorkspaceBackupSettings } from "./WorkspaceBackupSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const PASSWORD = "correct horse battery";
const summary = { format: "tako.workspace-backup", version: 1, id: "archive-id", createdAt: "2026-09-11T00:00:00Z", appVersion: "1.0.0", files: 9, directories: 3, bytes: 1234, bots: 2, threads: 4, messages: 8, warnings: ["Routines will be paused"], exclusions: ["External sign-ins"] };
interface Asked { path: string; body: unknown; reply(body: unknown, status?: number): Promise<void> }
let root: Root;
let asked: Asked[];
let downloads: Array<{ href: string | null; name: string }>;

const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
const asksFor = (step: string) => asked.filter(({ path }) => path.split("?")[0]!.endsWith(`/${step}`));
const answer = async (step: string, body: unknown, status = 200) => {
  await see(() => expect(asksFor(step), `${step} was asked for`).not.toHaveLength(0));
  await asksFor(step).at(-1)!.reply(body, status);
};
const show = (device: string | null = null) => act(async () => root.render(
  createElement(OtherDeviceContext, { value: device ? { id: device, name: device, offline: false } : null }, createElement(WorkspaceBackupSettings)),
));
const leave = () => act(async () => root.render(null));
const open = (name: string) => [...document.querySelectorAll(`[data-panel-modal="${name}"]`)].filter((dialog) => !dialog.closest("[data-leaving]"));
const button = (label: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === label)!;
const press = (label: string, within?: ParentNode) => act(async () => { button(label, within).click(); });
const chooser = () => document.querySelector<HTMLInputElement>("input[type=file]")!;
const type = (field: HTMLInputElement, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const passwords = (name: string) => [...open(name)[0]!.querySelectorAll<HTMLInputElement>("input[type=password]")];
const offersBoth = () => !button("Export full backup").disabled && !chooser().disabled;
const text = () => document.body.textContent!;

const showFree = async () => {
  await show();
  await answer("status", { busy: false });
  expect(offersBoth()).toBe(true);
};
const chooseFile = async () => {
  Object.defineProperty(chooser(), "files", { value: [new File(["archive"], "mine.takobackup")], configurable: true });
  await act(async () => { chooser().dispatchEvent(new Event("change", { bubbles: true })); });
};
const checkFile = async () => {
  await type(passwords("backup-import")[0]!, PASSWORD);
  await press("Check this file", open("backup-import")[0]);
};
const startChecking = async () => { await showFree(); await chooseFile(); await checkFile(); };
const confirmReplacing = async () => {
  await answer("upload", { id: "upload" });
  await answer("preview", { id: "stage", summary });
  await see(() => expect(open("backup-restore")).toHaveLength(1));
  await type(open("backup-restore")[0]!.querySelector<HTMLInputElement>("input")!, "REPLACE");
};

beforeEach(() => {
  forgetAnswers();
  localStorage.clear();
  asked = [];
  downloads = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => new Promise((resolve) => {
    asked.push({ path, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body, reply: (body, status = 200) => act(async () => {
      resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
    }) });
  }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { downloads.push({ href: this.getAttribute("href"), name: this.download }); });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("has both buttons there before the server answers, and opened again asks nothing", async () => {
  await show();
  expect(button("Export full backup").disabled).toBe(true);
  expect(chooser().disabled).toBe(true);
  await answer("status", { busy: false });
  expect(offersBoth()).toBe(true);
  await leave();
  await show();
  expect(offersBoth()).toBe(true);
  expect(asked).toHaveLength(1);
});

it("waits for a backup another window started, then offers both again", async () => {
  vi.useFakeTimers();
  await show();
  await act(async () => { await asked[0]!.reply({ busy: true }); await vi.advanceTimersByTimeAsync(0); });
  expect(text()).toContain("already running");
  expect(offersBoth()).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(1_500));
  await act(async () => { await asked[1]!.reply({ busy: false }); await vi.advanceTimersByTimeAsync(0); });
  expect(text()).not.toContain("already running");
  expect(offersBoth()).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(asked).toHaveLength(2);
});

it("says why it could not find out, and tries again when asked to", async () => {
  await show();
  await answer("status", { error: "The disk is full." }, 500);
  await see(() => expect(text()).toContain("The disk is full."));
  expect(offersBoth()).toBe(false);
  await press("Try again");
  await answer("status", { busy: false });
  expect(offersBoth()).toBe(true);
  expect(text()).not.toContain("The disk is full.");
});

it("exports once, downloads the file and keeps the password out of the address and the browser", async () => {
  await showFree();
  localStorage.setItem("tako-drafts", "private draft");
  localStorage.setItem("auth-token", "not exported");
  await press("Export full backup");
  const [password, again] = passwords("backup-export");
  await type(password!, PASSWORD);
  await type(again!, PASSWORD);
  await act(async () => { button("Export", open("backup-export")[0]).click(); button("Export", open("backup-export")[0]).click(); });
  await answer("export", { id: "download-id", filename: "fixture.takobackup" });
  expect(asksFor("export").map(({ body }) => body)).toEqual([{ password: PASSWORD, clientState: { "tako-drafts": "private draft" } }]);
  expect(downloads).toEqual([{ href: "/api/workspace-backup/download/download-id", name: "fixture.takobackup" }]);
  expect(JSON.stringify({ ...localStorage })).not.toContain(PASSWORD);
  await see(() => expect(open("backup-export")).toEqual([]));
});

it("knows, when opened again during an export, that it still runs, and offers both once it ends", async () => {
  await showFree();
  await press("Export full backup");
  for (const field of passwords("backup-export")) await type(field, PASSWORD);
  await press("Export", open("backup-export")[0]);
  await see(() => expect(asksFor("status")).toHaveLength(2));
  await answer("status", { busy: true });
  expect(text()).not.toContain("already running");
  await leave();
  await show();
  expect(text()).toContain("already running");
  expect(offersBoth()).toBe(false);
  await answer("export", { id: "download-id", filename: "fixture.takobackup" });
  await new Promise((done) => setTimeout(done, 80));
  await answer("status", { busy: false });
  await see(() => expect(offersBoth()).toBe(true));
});

it("downloads another computer's backup from that computer", async () => {
  await show("laptop");
  await answer("status", { busy: false });
  await press("Export full backup");
  for (const field of passwords("backup-export")) await type(field, PASSWORD);
  await press("Export", open("backup-export")[0]);
  await answer("export", { id: "download-id", filename: "fixture.takobackup" });
  expect(new Set(asked.map(({ path }) => new URL(path, "http://here").search))).toEqual(new Set(["?onDevice=laptop"]));
  expect(downloads).toEqual([{ href: "/api/workspace-backup/download/download-id?onDevice=laptop", name: "fixture.takobackup" }]);
});

it("replaces everything only after the checked file and the typed word, then says how to finish, also when opened again", async () => {
  await startChecking();
  await answer("upload", { id: "upload" });
  await answer("preview", { id: "stage", summary });
  await see(() => expect(open("backup-restore")).toHaveLength(1));
  const dialog = open("backup-restore")[0]!;
  expect(asksFor("upload")[0]!.body).toBeInstanceOf(File);
  expect(asksFor("preview")[0]!.body).toEqual({ id: "upload", password: PASSWORD });
  for (const fact of ["1.0.0", "1.2 KB", "Routines will be paused", "External sign-ins"]) expect(dialog.textContent).toContain(fact);
  await type(dialog.querySelector<HTMLInputElement>("input")!, "replace");
  expect(button("Replace everything here", dialog).disabled).toBe(true);
  await type(dialog.querySelector<HTMLInputElement>("input")!, "REPLACE");
  await press("Replace everything here", dialog);
  expect(localStorage.getItem(WORKSPACE_RESTORE_MARKER), "kept before the answer, so drafts come back when the answer is lost").toBe("stage");
  await answer("restore", { restartRequired: true, restoreId: "stage" });
  expect(asksFor("restore")[0]!.body).toEqual({ id: "stage", confirmation: "REPLACE" });
  await see(() => expect(text()).toContain("Fully quit Tako"));
  await answer("status", { busy: true, pendingRestore: true });
  await leave();
  await show();
  expect(text()).toContain("Fully quit Tako");
});

it("does not offer to replace anything after a wrong password", async () => {
  await startChecking();
  await answer("upload", { id: "upload" });
  await answer("preview", { error: "Wrong password" }, 400);
  await see(() => expect(open("backup-import")[0]!.textContent).toContain("Wrong password"));
  expect(open("backup-restore")).toEqual([]);
});

it("sends the file again when its upload or its check has expired", async () => {
  const expired = { error: "Backup expired; upload again" };
  await startChecking();
  await answer("upload", { id: "first" });
  await answer("preview", expired, 404);
  await see(() => expect(button("Check this file").disabled).toBe(false));
  await checkFile();
  await see(() => expect(asksFor("upload")).toHaveLength(2));
  await confirmReplacing();
  await press("Replace everything here");
  await answer("restore", expired, 404);
  await see(() => expect(open("backup-restore")).toEqual([]));
  await checkFile();
  await see(() => expect(asksFor("upload")).toHaveLength(3));
});

it("doesn't ask to replace everything when the import was closed during the check", async () => {
  await startChecking();
  await answer("upload", { id: "upload" });
  await see(() => expect(asksFor("preview")).toHaveLength(1));
  await press("Cancel", open("backup-import")[0]);
  await answer("preview", { id: "stage", summary });
  await see(() => expect(offersBoth()).toBe(true));
  expect(open("backup-restore")).toEqual([]);
});

it.each(["upload", "preview"])("says nothing about a failed %s once the import is closed", async (failing) => {
  await startChecking();
  if (failing === "preview") await answer("upload", { id: "upload" });
  await see(() => expect(asksFor(failing)).toHaveLength(1));
  await press("Cancel", open("backup-import")[0]);
  await answer(failing, { error: "The backup can't be read." }, 500);
  await see(() => expect(offersBoth()).toBe(true));
  expect(text()).not.toContain("The backup can't be read.");
});
