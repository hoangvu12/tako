import { t } from "@/lib/i18n";
import { phoneBridge } from "@/lib/phone-bridge";

const LINK_KEPT_MS = 60_000;

export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), LINK_KEPT_MS);
}

/** The phone app's web view (Capacitor 8) ignores a click on a download link. */
export async function saveFile(file: File): Promise<"downloaded" | "shared"> {
  const phone = phoneBridge();
  if (!phone) {
    downloadFile(file);
    return "downloaded";
  }
  if (!phone.shareFile) throw new Error(t("mobile.file.cannotSave"));
  await phone.shareFile(file);
  return "shared";
}
