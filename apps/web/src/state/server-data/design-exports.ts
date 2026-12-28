import { useSyncExternalStore } from "react";
import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { phoneBridge } from "@/lib/phone-bridge";
import { friendlyError } from "@/lib/plain-error";
import type { DesignExport, DesignExportRequest } from "../../../../../packages/shared/design/export";
import { designExportFilePath, designExportPath, designExportsPath } from "../../../../../packages/shared/design/routes";
import { ApiError } from "../api";
import { sendTo } from "./changes";

export type ShownExport =
  | { state: "working"; done: number; of: number; cancel(): void }
  | { state: "saved"; picturesNote?: string }
  | { state: "failed"; error: string };

const ASK_EVERY_MS = 400;

const shownExports = new Map<string, ShownExport>();
const listeners = new Set<() => void>();

function show(designId: string, shown: ShownExport | null): void {
  if (shown) shownExports.set(designId, shown);
  else shownExports.delete(designId);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function useDesignExport(designId: string): ShownExport | null {
  return useSyncExternalStore(subscribe, () => shownExports.get(designId) ?? null);
}

export function forgetExportResult(designId: string): void {
  if (shownExports.get(designId)?.state !== "working") show(designId, null);
}

async function save(path: string, name: string): Promise<void> {
  const phone = phoneBridge();
  if (phone) {
    if (!phone.shareFile) throw new Error(t("mobile.file.cannotSave"));
    const answer = await fetch(path);
    if (!answer.ok) throw new Error(t("design.export.failed"));
    return phone.shareFile(new File([await answer.blob()], name, { type: answer.headers.get("content-type")! }));
  }
  const link = document.createElement("a");
  link.href = path;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

export async function exportDesign(botId: string, designId: string, request: DesignExportRequest): Promise<void> {
  let isWanted = true, askNow = () => {};
  const cancel = () => {
    isWanted = false;
    show(designId, null);
    askNow();
  };
  show(designId, { state: "working", done: 0, of: 0, cancel });
  try {
    let now = await sendTo<DesignExport>(THIS_DEVICE, { path: designExportsPath(botId, designId), method: "POST", body: request });
    const path = designExportPath(botId, designId, now.id);
    while (isWanted && now.state === "working") {
      show(designId, { state: "working", done: now.done, of: now.of, cancel });
      await new Promise<void>((resolve) => { askNow = resolve; setTimeout(resolve, ASK_EVERY_MS); });
      if (isWanted) now = await sendTo<DesignExport>(THIS_DEVICE, { path, method: "GET" }).catch((error: unknown) => { if (error instanceof ApiError) throw error; return now; });
    }
    if (!isWanted) return void sendTo(THIS_DEVICE, { path, method: "DELETE" }).catch(() => undefined);
    if (now.state === "failed") throw new Error(now.error);
    if (now.state !== "ready") return;
    await save(designExportFilePath(botId, designId, now.id), now.file);
    show(designId, { state: "saved", picturesNote: now.picturesNote });
  } catch (error) {
    if (isWanted) show(designId, { state: "failed", error: friendlyError(error, t("design.export.failed")) });
  }
}
