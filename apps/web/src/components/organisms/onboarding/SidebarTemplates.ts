import { markDialogHandoff } from "@/components/molecules/dialog-exit";

const OPEN_TEMPLATES = "tako:open-templates";
let hosts = 0;
let handoffAt = 0;

export function takeTemplatesHandoff(): boolean {
  const fresh = Date.now() - handoffAt < 1_000;
  handoffAt = 0;
  return fresh;
}

export function markTemplatesHandoff(): void {
  handoffAt = Date.now();
  markDialogHandoff();
}

let returnAt = 0;
export function markConnectAppsReturn(): void {
  returnAt = Date.now();
  markDialogHandoff();
}

export function takeConnectAppsReturn(): boolean {
  const fresh = Date.now() - returnAt < 1_000;
  returnAt = 0;
  return fresh;
}

export function openTemplates(fromDialog = false): boolean {
  if (hosts === 0) return false;
  if (fromDialog) markTemplatesHandoff();
  window.dispatchEvent(new Event(OPEN_TEMPLATES));
  return true;
}

export function onOpenTemplates(open: () => void): () => void {
  hosts++;
  window.addEventListener(OPEN_TEMPLATES, open);
  return () => {
    hosts--;
    window.removeEventListener(OPEN_TEMPLATES, open);
  };
}
