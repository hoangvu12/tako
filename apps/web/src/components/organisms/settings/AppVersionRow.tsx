import { useEffect, useState, type ReactNode } from "react";

import { appVersion, openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";

import type { AppUpdateBridge, AppUpdateState } from "../../../../../desktop/app-update.mjs";
import { RELEASES_PAGE } from "../../../../../../packages/shared/release-notes";
import { productName } from "@/lib/brand";
import { ItemRow } from "@/components/molecules/ListRows";
import { Button } from "@/components/atoms/Button";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";

export function UpdateRow({ title, hint, action, disabled, onClick, ...rest }: { title: string; hint?: string; action: string; disabled?: boolean; onClick: () => void; "data-settings-open": string }) {
  return (
    <ItemRow {...rest} title={title} hint={hint}>
      <Button size="row" aria-label={`${title}: ${action}`} disabled={disabled} onClick={onClick}>
        <SteadyLabel words={[t("settings.updates.check"), t("common.checking")]}>{action}</SteadyLabel>
      </Button>
    </ItemRow>
  );
}

export function showsOtherServer(): boolean {
  return window.takoDesktop?.app?.ownPage === false;
}

function ownVersionTitle(other: boolean): string {
  const version = window.takoDesktop?.app?.version ?? appVersion();
  return other ? t("settings.updates.appVersion", { app: productName(), version }) : `${productName()} ${version}`;
}

let lastKnown: AppUpdateState | null = null;

export function AppVersionRow({ fallback }: { fallback: ReactNode }) {
  const bridge = window.takoDesktop?.appUpdate;
  const other = showsOtherServer();
  const [update, setUpdate] = useState<AppUpdateState | null>(bridge ? lastKnown : { ready: null, mode: "notice" });
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    let heard = false;
    const show = (state: AppUpdateState) => { lastKnown = state; setUpdate(state); };
    const unsubscribe = bridge.onState(state => { if (active) { heard = true; show(state); } });
    void bridge.state().then(state => { if (active && !heard) show(state); }, () => { if (active && !heard) show({ ready: null, mode: "notice" }); });
    return () => { active = false; unsubscribe(); };
  }, [bridge]);
  if (!update) return <><UpdateRow data-settings-open="app-update" title={ownVersionTitle(other)} action={t("settings.updates.check")} disabled onClick={() => {}} />{other && fallback}</>;
  if (update.mode === "dev") {
    return <ItemRow data-settings-row="app-version" title={t("appUpdate.devTitle", { app: productName() })} hint={t("appUpdate.devHint")} />;
  }
  if (update.mode !== "self" || !bridge) return <>{fallback}</>;
  return <><OwnAppRow bridge={bridge} update={update} other={other} />{other && fallback}</>;
}

function OwnAppRow({ bridge, update, other }: { bridge: AppUpdateBridge; update: AppUpdateState; other: boolean }) {
  const [asked, setAsked] = useState<"checking" | "done" | null>(null);
  const [restarting, setRestarting] = useState(false);
  const title = ownVersionTitle(other);
  const ready = update.ready;
  if (ready) {
    const restart = () => {
      setRestarting(true);
      void bridge.restart().then(ok => { if (!ok) setRestarting(false); }, () => setRestarting(false));
    };
    return <UpdateRow data-settings-open="app-update" title={title} hint={t("appUpdate.ready", { version: ready })} action={restarting ? t("settings.updates.restartingShort") : t("appUpdate.restart")} disabled={restarting} onClick={restart} />;
  }
  if (update.available && update.blocked === "move") {
    return <UpdateRow data-settings-open="app-update" title={title} hint={t("appUpdate.moveHint", { app: productName() })} action={t("appUpdate.move")} onClick={() => void bridge.move?.()} />;
  }
  if (update.manual) {
    const open = () => void (bridge.open ? bridge.open() : openExternalLink(RELEASES_PAGE));
    return <UpdateRow data-settings-open="app-update" title={title} hint={t("appUpdate.manualHint", { version: update.manual.version })} action={t("appUpdate.manual", { version: update.manual.version })} onClick={open} />;
  }
  if (update.available && update.retrying) {
    return <UpdateRow data-settings-open="app-update" title={title} hint={`${t("appUpdate.retrying")} · ${t("appUpdate.retryingHint")}`} action={t("common.checking")} disabled onClick={() => {}} />;
  }
  if (update.available && (update.progress != null || update.checking)) {
    const percent = update.progress == null ? null : Math.round(update.progress * 100);
    const hint = percent === null ? t("appUpdate.downloading", { version: update.available }) : `${t("appUpdate.downloading", { version: update.available })} · ${t("appUpdate.percent", { percent })}`;
    return <UpdateRow data-settings-open="app-update" title={title} hint={hint} action={t("common.checking")} disabled onClick={() => {}} />;
  }
  const checking = asked === "checking" || update.checking === true;
  const hint = asked === "done" && !checking ? (update.failed ? t("sidebar.update.checkFailed") : t("appUpdate.latest")) : undefined;
  const check = () => {
    setAsked("checking");
    void bridge.download?.().then(() => setAsked("done"), () => setAsked("done"));
  };
  return <UpdateRow data-settings-open="app-update" title={title} hint={hint} action={checking ? t("common.checking") : t("settings.updates.check")} disabled={checking} onClick={check} />;
}
