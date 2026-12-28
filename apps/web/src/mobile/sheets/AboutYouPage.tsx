import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/atoms/Button";
import { askToDiscardProfile, useProfileForm } from "@/components/organisms/settings/ProfileSettings";
import { useAskBeforeLosing } from "@/components/molecules/ask-unsaved";
import { Problem } from "@/components/molecules/Problem";
import { t } from "@/lib/i18n";
import { closesOnBack } from "../back-layers";
import { Sheet } from "../Sheet";

export function AboutYouPage({ onClose, onHold }: { onClose: () => void; onHold: (holds: boolean) => void }) {
  const [closed, setClosed] = useState(false);
  const hasLeft = useRef(false);
  const close = () => { hasLeft.current = true; setClosed(true); onClose(); };
  const form = useProfileForm(close);
  const holds = form.holds && !closed;
  useAskBeforeLosing(holds, askToDiscardProfile, close);
  const leave = useRef(form.leave);
  leave.current = form.leave;
  useEffect(() => {
    if (!holds) return;
    onHold(true);
    const release = closesOnBack(() => { if (!hasLeft.current) leave.current(); });
    return () => { release(); onHold(false); };
  }, [holds, onHold]);
  return (
    <div data-no-swipe={holds ? "" : undefined} className="h-full">
      <Sheet open onClose={form.leave} back={form.leave} title={form.title}>
        <form className="flex flex-col gap-5 px-6 pt-1" onSubmit={(event) => { event.preventDefault(); if (form.canSubmit) form.submit(); }}>
          {form.body}
          <Problem at="inline" className="px-2.5">{form.error}</Problem>
          <div className="flex gap-2">
            <Button disabled={form.saving} onClick={form.leave} className="flex-1">{t("common.cancel")}</Button>
            <Button look="primary" busy={form.saving} busyLabel={t("settings.profile.saving")} type="submit" disabled={!form.canSubmit} className="flex-1">{form.submitLabel}</Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
