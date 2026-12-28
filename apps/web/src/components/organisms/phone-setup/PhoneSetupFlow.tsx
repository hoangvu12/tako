import { t } from "@/lib/i18n";
import { AlertTriangle, Check } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { Spinner } from "@/components/atoms/Spinner";
import { ItemRow, NoteRow } from "@/components/molecules/Row";
import { phonePairingManualCodeMode } from "@/lib/companion-state";
import { ConnectionDetail } from "./ConnectionDetail";
import { PairingQr } from "./PairingQr";
import { AnywhereUnavailableRows } from "./PhoneFlowRows";
import type { PhoneSetupController } from "./use-phone-setup";

export function PhoneSetupFlowView({ controller: c }: { controller: PhoneSetupController }) {
  const manualCodeMode = phonePairingManualCodeMode(Boolean(c.state?.pairing), c.pairingLink);

  if (c.phase === "choose-route") return <AnywhereUnavailableRows c={c} />;

  if (c.phase === "verifying") {
    return (
      <>
        <ItemRow
          title={<span className="inline-flex items-center gap-2"><Spinner size="text" />
            {c.tailscaleFallback ? t("phone.verifying.tailscale") : t("phone.verifying.local")}</span>}
        >
          <Button size="row" onClick={c.cancel}>{t("common.cancel")}</Button>
        </ItemRow>
        {c.error && <NoteRow tone="danger">{c.error}</NoteRow>}
      </>
    );
  }

  if (c.phase === "success") {
    return (
      <ItemRow title={<span className="inline-flex items-center gap-2"><Check size={14} className="text-success" />{t("phone.success.title")}</span>}>
        <Button size="row" onClick={c.finish}>{t("phone.success.done")}</Button>
      </ItemRow>
    );
  }

  return (
    <>
      <ItemRow
        title={c.pairingExpired ? t("phone.code.expired") : t("settings.w6.phone.scan")}
        hint={!c.pairingExpired && manualCodeMode === "details" && c.state?.pairing ? t("phone.code.expiresIn", { seconds: c.secondsLeft }) : undefined}
      >
        {c.pairingExpired && <Button size="row" onClick={c.refreshCode}>{t("settings.w6.phone.newCode")}</Button>}
        <Button size="row" onClick={c.cancel}>{t("common.cancel")}</Button>
      </ItemRow>
      {!c.pairingExpired && c.pairingLink && (
        <div className="flex justify-center px-3.5 pb-3">
          <div className="rounded-field bg-white p-4 outline outline-[0.5px] -outline-offset-[0.5px] outline-transparent" aria-label={t("phone.code.qrAria")}>
            <PairingQr value={c.pairingLink} size={220} level="L" bgColor="#ffffff" fgColor="#000000" shapeRendering="crispEdges" />
          </div>
        </div>
      )}
      {!c.pairingExpired && c.localFallback && c.state?.publicNetwork && (
        <p role="note" className="flex gap-2 px-3.5 pb-2.5 text-label text-ink-secondary">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" />{t("phone.code.publicNetwork", { network: c.state.publicNetwork })}
        </p>
      )}
      {!c.pairingExpired && c.state?.pairing && (
        <ItemRow title={t("phone.code.manual")}>
          <span className="font-mono text-lead tracking-[0.2em] text-ink">{c.state.pairing.code}</span>
        </ItemRow>
      )}
      {!c.pairingExpired && c.state?.pairing && c.address && (
        <ConnectionDetail label={t("phone.code.address")} value={`${c.address}:${c.pairingPort}`} />
      )}
    </>
  );
}
