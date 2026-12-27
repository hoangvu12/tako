import { t } from "@/lib/i18n";
import { Sheet } from "../Sheet";
import { PhoneRuleLists } from "./PermissionRuleLists";

export function PermissionsPage({ onClose }: { onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title={t("settings.pane.permissions")}>
      <div data-phone-permissions="page" className="flex flex-col pb-6">
        <PhoneRuleLists />
      </div>
    </Sheet>
  );
}
