// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/other-device", async (original) => ({ ...await original<typeof import("@/lib/other-device")>(), useDeviceApi: () => fixture.api }));

const { WorkspaceBackupSettings } = await import("./WorkspaceBackupSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const summary = { format: "tako.workspace-backup", version: 1, id: "archive-id", createdAt: "2026-09-11T00:00:00Z", appVersion: "1.0.0", files: 9, directories: 3, bytes: 1234, bots: 2, threads: 4, messages: 8, warnings: [], exclusions: [] };
let root: Root;
let finishCheck: (stage: unknown) => void;
const open = (name: string) => [...document.querySelectorAll(`[data-panel-modal="${name}"]`)].filter((dialog) => !dialog.closest("[data-leaving]"));
const button = (name: string, label: string) => [...open(name)[0]!.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === label)!;
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });

beforeEach(async () => {
  fixture.api.mockImplementation(async (path: string) => {
    if (path.endsWith("/status")) return { busy: false };
    if (path.endsWith("/upload")) return { id: "upload" };
    return new Promise((resolve) => { finishCheck = resolve; });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(WorkspaceBackupSettings)));
  await settle();
  const picker = document.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(picker, "files", { value: [new File(["archive"], "mine.takobackup")] });
  await act(async () => { picker.dispatchEvent(new Event("change", { bubbles: true })); });
  const password = open("backup-import")[0]!.querySelector<HTMLInputElement>("input[type=password]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(password, "correct horse battery");
    password.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { button("backup-import", "Check this file").click(); });
  await settle();
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

it("asks to replace everything once the file is checked", async () => {
  await act(async () => finishCheck({ id: "stage", summary }));
  await settle();
  expect(open("backup-restore")).toHaveLength(1);
});

it("doesn't ask to replace everything when the import was closed during the check", async () => {
  await act(async () => { button("backup-import", "Cancel").click(); });
  await act(async () => finishCheck({ id: "stage", summary }));
  await settle();
  expect(open("backup-restore")).toEqual([]);
});
