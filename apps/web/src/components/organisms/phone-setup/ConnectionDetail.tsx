import { useState } from "react";
import { t } from "@/lib/i18n";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { Button } from "@/components/atoms/Button";
import { ItemRow } from "@/components/molecules/Row";
import { CopyIconButton } from "@/components/molecules/CopyButton";

export const addressPreview = (value: string): string => {
  if (value.length < 10) return value;
  if (value.length < 17) return `${value.slice(0, 4)}…${value.slice(-3)}`;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
};

export function ConnectionDetail({ label, value }: { label: string; value: string }) {
  const [revealed, setRevealed] = useState(false);
  const preview = addressPreview(value);

  return (
    <ItemRow title={label} value={<span className="font-mono text-small">{revealed ? value : preview}</span>}>
      {preview !== value && <Button size="row" onClick={() => setRevealed((current) => !current)}>
        <SteadyLabel words={[t("automations.address.hideSecret"), t("automations.address.revealSecret")]}>
          {t(revealed ? "automations.address.hideSecret" : "automations.address.revealSecret")}
        </SteadyLabel>
      </Button>}
      <CopyIconButton size="row" text={value} label={t("settings.domain.copyField", { field: label })} />
    </ItemRow>
  );
}
