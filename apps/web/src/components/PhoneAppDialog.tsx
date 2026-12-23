import { t } from "@/lib/i18n";
import { MobilePairingCard } from "./MobilePairingCard";
import { GrokDialog } from "./ui/GrokDialog";

export function PhoneAppDialog({ open, onClose, remote }: {
  open: boolean;
  onClose: () => void;
  /** the window shows another server's page: its own pairing code */
  remote: boolean;
}) {
  if (!open) return null;
  return (
    <GrokDialog data-panel-modal="phone" title={t("sidebar.menu.connectPhone")} width={480} onClose={onClose}>
      <MobilePairingCard remote={remote} direct={{ onDone: onClose }} />
    </GrokDialog>
  );
}
