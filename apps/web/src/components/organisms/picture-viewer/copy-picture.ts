import { t } from "@/lib/i18n";

async function pngBlob(src: string): Promise<Blob> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(t("attach.imageUnavailable"));
  const blob = await response.blob();
  if (blob.type === "image/png") return blob;
  const url = URL.createObjectURL(blob);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = document.createElement("canvas");
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(t("attach.copyImageFailed"));
    context.drawImage(picture, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob((png) => png ? resolve(png) : reject(new Error(t("attach.copyImageFailed"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function copyPicture(src: string): Promise<boolean> {
  if (typeof ClipboardItem !== "function" || !navigator.clipboard?.write) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob(src) })]);
    return true;
  } catch {
    return false;
  }
}
