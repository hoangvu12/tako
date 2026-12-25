import { t } from "@/lib/i18n";
import { MobilePairingCard } from "./MobilePairingCard";
import { GrokDialog } from "./ui/GrokDialog";

export function PhoneAppDialog({ open, onClose }: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <GrokDialog data-panel-modal="phone" title={t("sidebar.menu.connectPhone")} width={480} onClose={onClose}>
      <MobilePairingCard direct={{ onDone: onClose }} />
    </GrokDialog>
  );
}
