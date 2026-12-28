import { t } from "@/lib/i18n";
import { MobilePairingCard } from "./MobilePairingCard";
import { Dialog } from "@/components/molecules/Dialog";

export function PhoneAppDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog data-panel-modal="phone" title={t("sidebar.menu.connectPhone")} onClose={onClose}>
      <MobilePairingCard direct={{ onDone: onClose }} />
    </Dialog>
  );
}
