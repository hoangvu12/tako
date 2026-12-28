import type { ReactNode } from "react";

import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { t } from "@/lib/i18n";

export function PhonePanelBar({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <div data-panel-bar className="relative flex shrink-0 items-center justify-end gap-2">
      {children}
      <IconButton look="floating" size="card" onClick={onClose} label={t("botPanel.closePanel")}>
        <Icon name="close" size={16} />
      </IconButton>
    </div>
  );
}
