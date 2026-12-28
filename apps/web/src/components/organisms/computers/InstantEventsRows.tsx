import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { useInstantEvents, useInstantEventsSwitch } from "@/state/server-data/instant-events";
import { Button } from "@/components/atoms/Button";
import { NoteRow, RowText, rowCls } from "@/components/molecules/Row";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { LoadFailed } from "@/components/molecules/LoadFailed";

export function InstantEventsRows({ homeName }: { homeName: string }) {
  const listed = useInstantEvents(), { turn, notTurned } = useInstantEventsSwitch();
  const { value: view, failed } = listed;
  if (!view && failed) return <LoadFailed askAgain={listed.askAgain} />;
  return (
    <>
      <SwitchRow data-panel-row="instant-events" title={t("settings.instant.title")} hint={notTurned ? <span role="alert" className="text-danger">{notTurned}</span> : t("settings.instant.hint")}
        checked={view?.on ?? false} disabled={!view} onChange={() => void turn(!view?.on)} />
      {view?.allowAt && (
        <div className={rowCls} data-panel-row="instant-events-allow">
          <RowText tone="warn" title={t("settings.instant.allow")} hint={t("settings.instant.allowHint", { name: homeName })} />
          <Button look="primary" size="row" onClick={() => void openExternalLink(view.allowAt!)}>{t("settings.instant.openTailscale")}</Button>
        </div>
      )}
      {view?.address && (
        <div className={rowCls} data-panel-row="instant-events-address">
          <RowText title={t("settings.instant.address")} />
          <span className="min-w-0 text-end text-label text-ink-secondary wrap-anywhere">{new URL(view.address).hostname}</span>
        </div>
      )}
      {view?.trouble && <NoteRow tone="warn">{view.trouble}</NoteRow>}
    </>
  );
}
