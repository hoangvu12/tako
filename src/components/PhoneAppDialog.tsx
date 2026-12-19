import { t } from "@/lib/i18n";
import { MobilePairingCard } from "./MobilePairingCard";
import { GrokDialog } from "./ui/GrokDialog";

/** Connect your phone: one QR at once that pairs the phone with this place. */
export function PhoneAppDialog({ open, onClose, remote, cloudHome }: {
  open: boolean;
  onClose: () => void;
  /** the window shows another server's page: its own pairing code */
  remote: boolean;
  cloudHome: boolean;
}) {
  if (!open) return null;
  return (
    <GrokDialog data-panel-modal="phone" title={t("sidebar.menu.connectPhone")} width={480} onClose={onClose}>
      <MobilePairingCard remote={remote} cloudHome={cloudHome} direct={{ onDone: onClose }} />
    </GrokDialog>
  );
}
