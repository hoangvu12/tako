import { formatBytes } from "@/lib/format-bytes";
import { Dialog } from "@/components/molecules/Dialog";
import { rowCls, rowHintCls, RowText, RowValue } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { AppPayload } from "../../../../../../packages/shared/app";

export function PageAbout({ page, onClose }: { page: AppPayload; onClose: () => void }) {
  const { bytes, network: { connect, resources } } = page;
  const addresses = [...new Set([...resources, ...connect].map((origin) => origin.replace(/^https:\/\//, "")))];
  return (
    <Dialog size="question" title={t("chat.preview.about")} onClose={onClose}>
      <Rows className="[--row-hint-overflow:visible] [--row-hint-space:normal]">
        <div className={rowCls}><RowText title={t("app.info.size")} /><RowValue value={formatBytes(bytes)} /></div>
        <div className={rowCls}><RowText title={t("chat.preview.loadsFrom")} hint={addresses.join(", ")} /></div>
        <p className={cn(rowCls, rowHintCls, "m-0")}>{t("chat.preview.locked")}</p>
      </Rows>
    </Dialog>
  );
}
