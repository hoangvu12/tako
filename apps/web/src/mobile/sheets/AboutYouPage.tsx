import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/atoms/Button";
import { useProfileForm } from "@/components/organisms/settings/ProfileSettings";
import { t } from "@/lib/i18n";
import { closesOnBack, Sheet } from "../Sheet";

export function AboutYouPage({ onClose, onHold }: { onClose: () => void; onHold: (holds: boolean) => void }) {
  const [closed, setClosed] = useState(false);
  const form = useProfileForm(() => { setClosed(true); onClose(); });
  const holds = form.holds && !closed;
  const leave = useRef(form.leave);
  leave.current = form.leave;
  useEffect(() => {
    if (!holds) return;
    onHold(true);
    const release = closesOnBack(() => leave.current());
    return () => { release(); onHold(false); };
  }, [holds, onHold]);
  return (
    <div data-no-swipe={holds ? "" : undefined} className="h-full">
      <Sheet open onClose={form.leave} back={form.leave} title={form.title}>
        <form className="flex flex-col gap-5 px-6 pt-1" onSubmit={(event) => { event.preventDefault(); if (form.canSubmit) form.submit(); }}>
          {form.body}
          {form.error && <p role="alert" className="m-0 px-3 text-[14px] leading-5 text-danger">{form.error}</p>}
          <div className="flex gap-2">
            <Button disabled={form.saving} onClick={form.leave} className="flex-1">{t("common.cancel")}</Button>
            <Button look="primary" busy={form.saving} busyLabel={t("settings.profile.saving")} type="submit" disabled={!form.canSubmit} className="flex-1">{form.submitLabel}</Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
