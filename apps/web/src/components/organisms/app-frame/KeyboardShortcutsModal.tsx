import {
  isMacPlatform,
  shortcutGroupsFor,
  shortcutKeysForPlatform,
  type ShortcutItem,
} from "@/lib/keyboard-shortcuts";
import { useSendKey } from "@/lib/send-key";
import { Dialog } from "@/components/molecules/Dialog";
import { t } from "@/lib/i18n";

export interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

function ShortcutRow({ item, isMac }: { item: ShortcutItem; isMac: boolean }) {
  const keys = shortcutKeysForPlatform(item, isMac);

  return (
    <div className="flex min-h-[35px] items-center justify-between gap-4 border-b border-transparent py-1.5 last:border-b-0">
      <span className="text-label text-ink drawer:text-lead">{t(item.description)}</span>
      <div className="flex shrink-0 items-center gap-1">
        {keys.map((key, index) => (
          <kbd
            key={index}
            className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] bg-menu px-1 font-sans text-[12px] leading-4 text-ink-secondary shadow-[0_1px_1px_rgb(28_28_28/0.04)]"
          >
            {key}
          </kbd>
        ))}
      </div>
    </div>
  );
}

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  const isMac = isMacPlatform();
  const sendKey = useSendKey();
  if (!open) return null;
  const groups = shortcutGroupsFor(sendKey);
  return (
    <Dialog data-panel-modal="shortcuts" title={t("settings.advanced.about.shortcuts")} size="page" onClose={onClose}>
      <p className="mb-5 mt-0 max-w-[440px] px-2.5 text-label font-medium text-ink-secondary drawer:px-1 drawer:text-lead drawer:font-normal">{t("settings.docs.shortcuts.hint")}</p>
      <div className="grid grid-cols-1 gap-x-16 gap-y-5 px-2.5 pb-2 drawer:px-1 md:grid-cols-2">
        {groups.map((group) => (
          <section key={group.category} aria-label={t(group.category)} className="min-w-0">
            <h3 className="m-0 pb-1.5 text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{t(group.category)}</h3>
            {group.items.map((item) => <ShortcutRow key={item.id} item={item} isMac={isMac} />)}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
