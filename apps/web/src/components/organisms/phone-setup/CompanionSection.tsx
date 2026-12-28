import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import type { CompanionState } from "./companion-types";
import { PhoneSetupFlowView } from "./PhoneSetupFlow";
import { usePhoneSetupController } from "./use-phone-setup";
import { ConnectionDetail } from "./ConnectionDetail";
import { MobilePairingCard } from "./MobilePairingCard";
import { Button } from "@/components/atoms/Button";
import { Switch } from "@/components/atoms/Switch";
import { ItemRow, NavRow, NoteRow } from "@/components/molecules/Row";
import { useSubPage } from "@/components/molecules/sub-page";
import { PHONE_ADVANCED_PAGE } from "@/components/organisms/settings/settings-page-ids";
import { Rows } from "@/components/molecules/RowGroup";
import { SlidersHorizontal } from "@/icons";
import { Problem } from "@/components/molecules/Problem";

export interface TailscalePairingStatus {
  ready: boolean;
  title: string;
}

export function deriveTailscalePairingStatus(
  state: Pick<CompanionState, "enabled" | "tailscale" | "tailnetName" | "error">,
  routeAvailable: boolean,
): TailscalePairingStatus {
  if (state.error) {
    return { ready: false, title: t("remote.status.attention") };
  }
  if (routeAvailable && state.tailnetName) {
    return { ready: true, title: t("remote.tailscale.ready", { name: state.tailnetName }) };
  }
  if (state.tailscale) {
    return { ready: false, title: t("remote.tailscale.magicDns") };
  }
  if (state.enabled) {
    return { ready: false, title: t("remote.tailscale.notConnected") };
  }
  return { ready: false, title: t("remote.tailscale.already") };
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
    <Rows>
      <NavRow data-panel-page={PHONE_ADVANCED_PAGE} icon={SlidersHorizontal} title={t("settings.w6.phone.advanced")} onClick={() => sub.open(PHONE_ADVANCED_PAGE, t("settings.w6.phone.advanced"))} />
    </Rows>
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

  const pairing = (
    <div ref={pairingFlow} tabIndex={-1} data-phone-pairing="computer" className="scroll-mt-4 rounded-window focus:outline-none">
      <Rows><PhoneSetupFlowView controller={c} /></Rows>
    </div>
  );

  if (advancedPage) {
    return (
      <>
        {phones}
        {(c.localFallback || c.tailscaleFallback) && pairing}
        <Rows>
          <ItemRow title={t("remote.title")}>
            <Switch
              checked={state.enabled}
              aria-label={t("remote.title")}
              disabled={c.busy}
              onCheckedChange={(on) => c.act((companion) => (on ? companion.start() : companion.stop()))}
            />
          </ItemRow>
          <ItemRow title={t("settings.w6.phone.tailscale")} hint={<span aria-live="polite">{tailscaleStatus.title}</span>}>
            {tailscaleStatus.ready ? (
              <Button size="row" disabled={c.busy} onClick={() => pair(c.useTailscale)}>{t("settings.w6.phone.pair")}</Button>
            ) : (
              <Button size="row" busy={c.busy} busyLabel={t("common.checking")} onClick={c.refreshTailscale}>
                {state.enabled ? t("remote.checkAgain") : t("settings.w6.phone.check")}
              </Button>
            )}
          </ItemRow>
          <ItemRow title={t("settings.w6.phone.wifi")}>
            <Button size="row" disabled={c.busy} onClick={() => pair(c.useLocal)}>{t("settings.w6.phone.pair")}</Button>
          </ItemRow>
          {localRoutes.map((route) => <ConnectionDetail key={`${route.label}:${route.value}`} {...route} />)}
          {problem && <NoteRow tone="danger">{problem}</NoteRow>}
        </Rows>
      </>
    );
  }

  return (
    <>
      {phones}
      {c.phase !== "intro" && pairing}

      <Problem at="row" className="pb-0">{c.phase === "intro" && c.error}</Problem>
      {advancedRow}
    </>
  );
}
