import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import {
  PhoneSetupFlowView,
  type CompanionState,
  usePhoneSetupController,
} from "./PhoneSetupFlow";
import { ConnectionDetail } from "./ConnectionDetail";
import { MobilePairingCard } from "./MobilePairingCard";
import { SettingRow, SettingsRows, Switch } from "./SettingsPrimitives";
import { NavRow, NoteRow, useSubPage } from "./ListRows";
import { PHONE_ADVANCED_PAGE } from "./settings-page-ids";
import { SlidersHorizontal } from "../icons";

export interface TailscalePairingStatus {
  kind: "unchecked" | "unavailable" | "magicdns" | "ready" | "error";
  title: string;
}

export function deriveTailscalePairingStatus(
  state: Pick<CompanionState, "enabled" | "tailscale" | "tailnetName" | "error">,
  routeAvailable: boolean,
): TailscalePairingStatus {
  if (state.error) {
    return {
      kind: "error",
      title: t("remote.status.attention"),
    };
  }
  if (routeAvailable && state.tailnetName) {
    return {
      kind: "ready",
      title: t("remote.tailscale.ready", { name: state.tailnetName }),
    };
  }
  if (state.tailscale) {
    return {
      kind: "magicdns",
      title: t("remote.tailscale.magicDns"),
    };
  }
  if (state.enabled) {
    return {
      kind: "unavailable",
      title: t("remote.tailscale.notConnected"),
    };
  }
  return {
    kind: "unchecked",
    title: t("remote.tailscale.already"),
  };
}

export function CompanionSection() {
  const c = usePhoneSetupController();
  const state = c.state;
  const pairingFlow = useRef<HTMLDivElement>(null);
  const sub = useSubPage();
  const advancedPage = sub.at === PHONE_ADVANCED_PAGE;
  const [pairPresses, setPairPresses] = useState(0);
  const pair = (start: () => void) => { start(); setPairPresses((count) => count + 1); };
  useEffect(() => {
    if (!advancedPage || !(c.localFallback || c.tailscaleFallback)) return;
    pairingFlow.current?.scrollIntoView({ block: "start" });
    pairingFlow.current?.focus({ preventScroll: true });
  }, [advancedPage, c.localFallback, c.tailscaleFallback, pairPresses]);
  const phones = (
    <div hidden={advancedPage} className={advancedPage ? undefined : "contents"}><MobilePairingCard thisComputer={c} /></div>
  );
  const advancedRow = (
    <SettingsRows>
      <NavRow data-panel-page={PHONE_ADVANCED_PAGE} icon={SlidersHorizontal} title={t("settings.w6.phone.advanced")} onClick={() => sub.open(PHONE_ADVANCED_PAGE, t("settings.w6.phone.advanced"))} />
    </SettingsRows>
  );
  if (!state) return <>{phones}{!advancedPage && advancedRow}</>;

  const tailscaleStatus = deriveTailscalePairingStatus(state, c.tailscaleAvailable);
  const localRoutes = [
    state.tailnetName ? { label: "Tailscale", value: `${state.tailnetName}:${state.port}` } : null,
    state.lan ? { label: t("remote.connection.wifi"), value: `${state.lan}:${state.port}` } : null,
    state.discovery?.name
      ? { label: t("remote.connection.discovery"), value: `${state.discovery.name}:${state.port}` }
      : null,
    ...(state.addresses ?? [])
      .filter((address) => address !== state.lan && address !== state.tailscale)
      .map((address, index) => ({
        label: t("remote.connection.localRoute", { index: index + 1 }),
        value: `${address}:${state.port}`,
      })),
  ].filter((route): route is { label: string; value: string } => Boolean(route));
  const problem = c.error ?? state.error;

  // the connection's own page: Pair over Tailscale or Wi-Fi draws the pairing flow here, above the rows, and goes to it
  if (advancedPage) {
    return (
      <>
        {phones}
        {(c.localFallback || c.tailscaleFallback) && (
          <div ref={pairingFlow} tabIndex={-1} data-phone-pairing="computer" className="scroll-mt-4 rounded-[14px] focus:outline-none">
            <SettingsRows><PhoneSetupFlowView controller={c} /></SettingsRows>
          </div>
        )}
        <SettingsRows>
          <SettingRow title={t("remote.title")}>
            <Switch
              checked={state.enabled}
              aria-label={t("remote.title")}
              disabled={c.busy}
              onClick={() => void c.act((companion) => (state.enabled ? companion.stop() : companion.start()))}
            />
          </SettingRow>
          <SettingRow title={t("settings.w6.phone.tailscale")} subtitle={<span aria-live="polite">{tailscaleStatus.title}</span>}>
            {tailscaleStatus.kind === "ready" ? (
              <button
                type="button"
                disabled={c.busy}
                onClick={() => pair(c.useTailscale)}
                className="ui-button"
              >
                {t("settings.w6.phone.pair")}
              </button>
            ) : (
              <button
                type="button"
                disabled={c.busy}
                onClick={c.refreshTailscale}
                className="ui-button"
              >
                {c.busy ? t("common.checking") : state.enabled ? t("remote.checkAgain") : t("settings.w6.phone.check")}
              </button>
            )}
          </SettingRow>
          <SettingRow title={t("settings.w6.phone.wifi")}>
            <button type="button" disabled={c.busy} onClick={() => pair(c.useLocal)} className="ui-button">{t("settings.w6.phone.pair")}</button>
          </SettingRow>
          {localRoutes.map((route) => <ConnectionDetail key={`${route.label}:${route.value}`} {...route} />)}
          {problem && <NoteRow tone="danger">{problem}</NoteRow>}
        </SettingsRows>
      </>
    );
  }

  return (
    <>
      {phones}
      {c.phase !== "intro" && (
        <div ref={pairingFlow} tabIndex={-1} data-phone-pairing="computer" className="scroll-mt-4 rounded-[14px] focus:outline-none">
          <SettingsRows><PhoneSetupFlowView controller={c} /></SettingsRows>
        </div>
      )}

      {c.phase === "intro" && c.error && <p role="alert" className="m-0 px-3.5 max-sm:px-4 text-[13px] leading-[18px] text-danger">{c.error}</p>}
      {advancedRow}
    </>
  );
}
