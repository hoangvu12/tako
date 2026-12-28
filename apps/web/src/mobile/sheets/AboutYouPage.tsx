import { useEffect, useRef, useState } from "react";
import { useProfileForm } from "@/components/organisms/settings/ProfileSettings";
import { t } from "@/lib/i18n";
import { closesOnBack, Sheet } from "../Sheet";

const BUTTON = "mobile-press flex min-h-11 flex-1 items-center justify-center rounded-full px-4 text-[15px] font-semibold";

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
            <button type="button" disabled={form.saving} onClick={form.leave} className={`${BUTTON} bg-ink/[0.06] text-ink`}>{t("common.cancel")}</button>
            <button type="submit" disabled={!form.canSubmit} className={`${BUTTON} bg-ink text-app disabled:opacity-40`}>{form.saving ? t("settings.profile.saving") : form.submitLabel}</button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
