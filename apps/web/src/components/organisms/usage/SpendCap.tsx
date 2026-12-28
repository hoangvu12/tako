import { useState } from "react";
import { t } from "@/lib/i18n";
import { formatCost } from "@/lib/usage-trace";
import { useCap } from "@/state/server-data/usage";
import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import { Problem } from "@/components/molecules/Problem";

export function SpendCap({ kind, id, capUsd }: {
  kind: "bot" | "routine";
  id: string;
  capUsd?: number;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(capUsd ? String(capUsd) : "");
  const [isInvalid, setIsInvalid] = useState(false);
  const [sent, setSent] = useState<"save" | "remove">("save");
  const cap = useCap({ kind, id });
  const error = isInvalid ? t("usage.cap.invalid") : cap.error;
  const save = async (usd: number | null) => {
    const isAmount = usd === null || (Number.isFinite(usd) && usd > 0);
    setIsInvalid(!isAmount);
    setSent(usd === null ? "remove" : "save");
    if (isAmount && await cap.save(usd)) setEditing(false);
  };
  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-1.5" data-spend-cap={id}>
        <span className="text-label text-ink">{capUsd ? t("usage.cap.amount", { amount: formatCost(capUsd) }) : t("usage.cap.none")}</span>
        <Button size="row" onClick={() => { setText(capUsd ? String(capUsd) : ""); setEditing(true); }}>{capUsd ? t("usage.cap.change") : t("usage.cap.set")}</Button>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-1.5" data-spend-cap={id} onSubmit={(event) => { event.preventDefault(); void save(Number(text)); }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <TextField autoFocus size="row" start={<span aria-hidden="true">$</span>} wrong={isInvalid} inputMode="decimal" aria-label={t("usage.cap.label")} value={text}
          onValueChange={(next) => setText(next.replace(/[^\d.]/g, ""))} className="max-w-20" placeholder="5" />
        <span className="text-label text-ink-secondary">{t("usage.cap.perWeek")}</span>
        <span className="flex items-center gap-1.5">
          <Button type="submit" size="row" busy={cap.busy && sent === "save"} disabled={cap.busy}>{t("usage.cap.save")}</Button>
          {capUsd ? <Button size="row" busy={cap.busy && sent === "remove"} disabled={cap.busy} onClick={() => void save(null)}>{t("usage.cap.remove")}</Button> : null}
          <Button size="row" look="quiet" onClick={() => setEditing(false)}>{t("common.cancel")}</Button>
        </span>
      </div>
      <p className="m-0 text-small text-ink-secondary">{t(kind === "bot" ? "usage.cap.botHint" : "usage.cap.routineHint")}</p>
      <Problem at="inline">{error}</Problem>
    </form>
  );
}
