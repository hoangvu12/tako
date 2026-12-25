import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import type { PhoneSetupController } from "./PhoneSetupFlow";

const ROW = "flex min-h-12 flex-wrap items-center justify-between gap-x-5 gap-y-2 px-3.5 py-2.5";
const LABEL = "min-w-0 flex-1 basis-48";
const TITLE = "text-[13px] leading-[18px] tracking-[-0.08px] text-ink";
const SECONDARY = "text-[13px] leading-[18px] tracking-[-0.08px] text-ink-secondary";

export function FlowRow({ title, detail, alert, children }: { title: ReactNode; detail?: ReactNode; alert?: boolean; children?: ReactNode }) {
  return (
    <div className={ROW}>
      <div className={LABEL}>
        <div className={TITLE}>{title}</div>
        {detail && <div role={alert ? "alert" : undefined} className={SECONDARY}>{detail}</div>}
      </div>
      {children && <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>}
    </div>
  );
}

export const ErrorLine = ({ children }: { children: ReactNode }) => <p role="alert" className="px-3.5 pb-2.5 text-[13px] leading-[18px] text-danger">{children}</p>;

export function AnywhereUnavailableRows({ c }: { c: PhoneSetupController }) {
  return (
    <FlowRow title={t("phone.wifiSlow.title")} detail={t("phone.wifiSlow.detail")} alert>
      <button type="button" disabled={c.busy} onClick={c.useLocal} className="ui-button">{t("common.tryAgain")}</button>
      <button type="button" onClick={c.cancel} className="ui-button">{t("phone.back")}</button>
    </FlowRow>
  );
}
