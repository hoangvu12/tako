import { useState } from "react";
import { Button } from "@/components/atoms/Button";
import { t } from "@/lib/i18n";
import { haptic } from "../haptics";
import { Sheet } from "../Sheet";
import { SettingsSection } from "./SettingsRow";

export function ConfirmPage({ open = true, title, heading, body, action, errorMessage, onConfirm, onCancel }: {
  open?: boolean;
  title: string;
  heading: string;
  body: string;
  action: string;
  errorMessage?: string;
  onConfirm: () => Promise<boolean | void>;
  onCancel: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirm = async () => {
    if (working) return;
    setWorking(true);
    setFailed(false);
    haptic("tap");
    try {
      const outcome = await onConfirm();
      if (outcome === false) { haptic("error"); setFailed(true); setWorking(false); }
    } catch {
      haptic("error");
      setFailed(true);
      setWorking(false);
    }
  };
  return (
    <Sheet open={open} onClose={working ? () => {} : onCancel} title={title} layerClassName="z-[80]">
      <SettingsSection card>
        <div className="px-4 py-4" aria-busy={working}>
          <p className="text-[16px] font-semibold text-ink">{heading}</p>
          <p className="mt-1 text-[14px] leading-5 text-ink-secondary">{body}</p>
          {failed && errorMessage && <p role="alert" className="mt-2 text-[14px] leading-5 text-danger">{errorMessage}</p>}
          <div className="mt-4 flex gap-2">
            <Button disabled={working} onClick={onCancel} className="flex-1">{t("mobile.settings.cancel")}</Button>
            <Button look="danger" busy={working} data-confirm-action onClick={() => void confirm()} className="flex-1">
              {action}
            </Button>
          </div>
        </div>
      </SettingsSection>
    </Sheet>
  );
}
