import type { ReactNode } from "react";

import { Loader2, type GlyphIcon } from "../icons";
import { t } from "@/lib/i18n";
import type { PhoneSetupController } from "./PhoneSetupFlow";
import { RowIcon } from "./ListRows";

const ROW = "flex min-h-12 flex-wrap items-center justify-between gap-x-5 gap-y-2 px-3.5 py-2.5";
const LABEL = "min-w-0 flex-1 basis-48";
const TITLE = "text-[13px] leading-[18px] tracking-[-0.08px] text-ink";
const SECONDARY = "text-[13px] leading-[18px] tracking-[-0.08px] text-ink-secondary";
export const FIELD = "h-8 w-56 max-w-full rounded-[10px] border border-transparent bg-menu px-3 text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-transparent disabled:opacity-50";

/** One Grok row: a label, an optional short line under it, and what sits on the right. */
export function FlowRow({ title, detail, alert, icon, children }: { title: ReactNode; detail?: ReactNode; alert?: boolean; icon?: GlyphIcon; children?: ReactNode }) {
  return (
    <div className={ROW}>
      {icon && <RowIcon icon={icon} />}
      <div className={LABEL}>
        <div className={TITLE}>{title}</div>
        {detail && <div role={alert ? "alert" : undefined} className={SECONDARY}>{detail}</div>}
      </div>
      {children && <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>}
    </div>
  );
}

export const ErrorLine = ({ children }: { children: ReactNode }) => <p role="alert" className="px-3.5 pb-2.5 text-[13px] leading-[18px] text-danger">{children}</p>;

export const WifiRow = ({ c }: { c: PhoneSetupController }) => (
  <FlowRow title={t("settings.w6.phone.wifi")} detail={t("settings.w6.phone.wifiDetail")}>
    <button type="button" disabled={c.busy || c.accountBusy} onClick={c.useLocal} className="ui-button">{t("settings.w6.phone.useWifi")}</button>
  </FlowRow>
);

export function AnywhereUnavailableRows({ c }: { c: PhoneSetupController }) {
  if (c.setupTimedOut) {
    return (
      <FlowRow title={t("phone.wifiSlow.title")} detail={t("phone.wifiSlow.detail")} alert>
        <button type="button" disabled={c.busy} onClick={c.useLocal} className="ui-button">{t("common.tryAgain")}</button>
        <button type="button" onClick={c.cancel} className="ui-button">{t("phone.back")}</button>
      </FlowRow>
    );
  }
  return (
    <FlowRow title={<span className="inline-flex items-center gap-2"><Loader2 size={13} className="animate-spin text-ink-secondary" />{t("phone.verifying.local")}</span>}>
      <button type="button" onClick={c.cancel} className="ui-button">{t("common.cancel")}</button>
    </FlowRow>
  );
}
