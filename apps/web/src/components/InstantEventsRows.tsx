import { useEffect, useState } from "react";

import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/store";
import type { InstantEvents } from "../../../../packages/shared/instant-events";
import { NoteRow, RowText, rowCls, SwitchRow } from "./ListRows";

const POLL_MS = 3_000;

export const setInstantEvents = (on: boolean) => api<InstantEvents>("/api/instant-events", { method: "PUT", body: JSON.stringify({ on }) });

export function InstantEventsRows({ homeName }: { homeName: string }) {
  const [view, setView] = useState<InstantEvents | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (saving) return;
    let live = true;
    const read = () => void api<InstantEvents>("/api/instant-events", { background: true }).then((next) => { if (live) setView(next); }, () => {});
    read();
    const timer = setInterval(read, POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, [saving]);

  async function turn(on: boolean) {
    setSaving(true);
    setError(null);
    try {
      setView(await setInstantEvents(on));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SwitchRow data-panel-row="instant-events" title={t("settings.instant.title")} hint={t("settings.instant.hint")}
        checked={view?.on ?? false} disabled={!view || saving} onChange={() => void turn(!view?.on)} />
      {view?.allowAt && (
        <div className={rowCls} data-panel-row="instant-events-allow">
          <RowText tone="warn" title={t("settings.instant.allow")} hint={t("settings.instant.allowHint", { name: homeName })} />
          <button type="button" className="ui-button ui-button-primary" onClick={() => void openExternalLink(view.allowAt!)}>{t("settings.instant.openTailscale")}</button>
        </div>
      )}
      {view?.address && (
        <div className={rowCls} data-panel-row="instant-events-address">
          <RowText title={t("settings.instant.address")} />
          <span className="min-w-0 text-end text-[13px] leading-[18px] text-ink-secondary wrap-anywhere">{new URL(view.address).hostname}</span>
        </div>
      )}
      {(error ?? view?.trouble) && <NoteRow tone={error ? "danger" : "warn"}>{error ?? view?.trouble}</NoteRow>}
    </>
  );
}
