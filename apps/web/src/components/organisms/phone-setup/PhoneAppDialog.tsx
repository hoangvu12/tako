import { t } from "@/lib/i18n";
import { MobilePairingCard } from "./MobilePairingCard";
import { GrokDialog } from "@/components/molecules/GrokDialog";

export function PhoneAppDialog({ onClose }: { onClose: () => void }) {
  return (
    <GrokDialog data-panel-modal="phone" title={t("sidebar.menu.connectPhone")} width={480} onClose={onClose}>
      <MobilePairingCard direct={{ onDone: onClose }} />
    </GrokDialog>
  );
}
