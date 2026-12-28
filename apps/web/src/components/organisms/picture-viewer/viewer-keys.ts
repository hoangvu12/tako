type PreviewKeyAction = "close" | "previous" | "next" | "zoomIn" | "zoomOut" | "fit" | "actual" | "copy" | null;

export function previewKeyAction(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey">, index: number, count: number): PreviewKeyAction {
  const { key } = event;
  if (key === "Escape") return "close";
  if (event.ctrlKey || event.metaKey) {
    if (key === "+" || key === "=") return "zoomIn";
    if (key === "-" || key === "_") return "zoomOut";
    if (key === "0") return "fit";
    if (key === "1") return "actual";
    if (key === "c" || key === "C") return "copy";
    return null;
  }
  if (key === "ArrowLeft" && index > 0) return "previous";
  if (key === "ArrowRight" && index < count - 1) return "next";
  return null;
}
