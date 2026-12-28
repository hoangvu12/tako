import { useState } from "react";
import { Check, Copy, X } from "@/icons";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";

export const addressPreview = (value: string): string => {
  if (value.length <= 3) return "…";
  if (value.length < 10) return `${value.slice(0, 3)}…`;
  if (value.length < 17) return `${value.slice(0, 4)}…${value.slice(-3)}`;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
};

export function ConnectionDetail({ label, value }: { label: string; value: string }) {
  const [revealed, setRevealed] = useState(false);
  const { state: copyState, copy } = useCopyFeedback(value);

  return (
    <div className="flex min-h-12 items-center gap-3 px-3.5 py-2.5">
      <div className="min-w-0 flex-1 truncate text-label text-ink">{label}</div>
      <div className="min-w-0 truncate font-mono text-small text-ink-secondary">{revealed ? value : addressPreview(value)}</div>
      <Button size="row" onClick={() => setRevealed((current) => !current)}>
        <SteadyLabel words={[t("automations.address.hideSecret"), t("automations.address.revealSecret")]}>
          {t(revealed ? "automations.address.hideSecret" : "automations.address.revealSecret")}
        </SteadyLabel>
      </Button>
      <IconButton size="row" onClick={copy} label={copyState === "failed" ? t("common.copyFailed") : t("settings.domain.copyField", { field: label })}>
        {copyState === "copied" ? <Check size={13} className="text-success" /> : copyState === "failed" ? <X size={13} className="text-danger" /> : <Copy size={13} />}
      </IconButton>
    </div>
  );
}
