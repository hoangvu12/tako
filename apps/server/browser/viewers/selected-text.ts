/** The page's selected text. */
export const SELECTED_TEXT = `(() => {
  let doc = document;
  let el = doc.activeElement;
  while (el && el.tagName === "IFRAME") {
    try {
      const inner = el.contentDocument;
      if (!inner) break;
      doc = inner;
      el = doc.activeElement;
    } catch { break; }
  }
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) {
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (typeof start === "number" && typeof end === "number" && end > start) return el.value.slice(start, end);
  }
  return doc.defaultView?.getSelection?.()?.toString() ?? "";
})()`;