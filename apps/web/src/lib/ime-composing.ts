/** isComposing, or keyCode 229: WebKit delivers the confirming Enter after compositionend. */
export function imeComposing(event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === 229;
}
