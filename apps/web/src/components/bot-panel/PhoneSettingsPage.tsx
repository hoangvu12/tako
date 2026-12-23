import { useCallback, useEffect, useState, type ReactNode } from "react";

import { SheetPush } from "@/mobile/SheetPush";

/** A pane of Settings on the phone, pushed over the open sheet with native UIKit physics and swipe-back. */
export function PhoneSettingsPage({ open, pageId, onClose, children }: { open: boolean; pageId: string; onClose: () => void; children: ReactNode }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [meta, setMeta] = useState({ title: "", innerBack: false });

  useEffect(() => {
    if (!root) return;
    const read = () => {
      const layer = root.querySelector(".settings-wipe-layer:not([data-wipe-out])") ?? root;
      const title = layer.querySelector(".settings-pane-title")?.textContent?.trim() ?? "";
      const innerBack = Boolean(layer.querySelector("[data-settings-back]"));
      setMeta((prev) => (prev.title === title && prev.innerBack === innerBack ? prev : { title, innerBack }));
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [root, pageId]);

  const goBack = useCallback(() => {
    const layer = root?.querySelector(".settings-wipe-layer:not([data-wipe-out])") ?? root;
    const inner = layer?.querySelector<HTMLButtonElement>("[data-settings-back]");
    if (inner) inner.click();
    else onClose();
  }, [root, onClose]);

  return (
    <SheetPush
      open={open}
      onClose={onClose}
      onBack={goBack}
      swipeBack={!meta.innerBack}
      title={meta.title || undefined}
      pageId={pageId}
      flush
      bodyClassName="pt-0! pb-0"
      contentRef={setRoot}
    >
      {children}
    </SheetPush>
  );
}
