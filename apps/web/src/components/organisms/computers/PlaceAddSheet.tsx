import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "@/components/atoms/icons/Icon";
import { t } from "@/lib/i18n";
import "@/styles/settings.css";

const FOCUSABLE = "button:not([disabled]):not([tabindex='-1']), input:not([disabled]):not([tabindex='-1']), [href], [tabindex='0']";

export function RailSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      if (event.key !== "Tab") return;
      const controls = [...(sheet.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
      if (!controls.length) return;
      event.preventDefault();
      const at = controls.indexOf(document.activeElement as HTMLElement);
      controls[at === -1 ? 0 : (at + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]!.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); if (opener?.isConnected) opener.focus(); };
  }, [onClose]);
  useEffect(() => {
    if (sheet.current?.contains(document.activeElement) && document.activeElement !== sheet.current) return;
    (sheet.current?.querySelector<HTMLElement>("[data-autofocus]") ?? sheet.current?.querySelector<HTMLElement>("#cloud-add-title"))?.focus();
  }, []);
  return <div className="settings-scrim" style={{ zIndex: 61 }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <div aria-hidden="true" className="settings-backdrop pointer-events-none" />
    <div ref={sheet} role="dialog" aria-modal="true" aria-labelledby="cloud-add-title" data-place-add-sheet tabIndex={-1}
      className="settings-dialog" style={{ width: "min(560px, 100vw - 32px)", overflowY: "auto", overscrollBehavior: "contain" }}>
      <button type="button" onClick={onClose} aria-label={t("cloudAdd.close")} className="settings-close"><Icon name="close" size={14} /></button>
      {children}
    </div>
  </div>;
}
