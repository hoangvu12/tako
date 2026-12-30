import { useState, type FormEvent } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { pairingLink, serverInstallCommand } from "@/lib/place-setup";
import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import { Card, SettingsLook } from "@/components/molecules/RowGroup";
import { CopyRow, fieldRowCls, NoteRow } from "@/components/molecules/Row";
import { FIELD_LABEL } from "@/components/atoms/field-look";
import { Dialog } from "@/components/molecules/Dialog";
import { PageIntro } from "@/components/molecules/PageHead";
import { DRAWER_STUCK_ACTIONS, RUNNING_WORDS } from "@/components/molecules/drawer-look";
import { Problem } from "@/components/molecules/Problem";
import { message } from "./vps-link-parts";

export function PlaceSetup({ onClose }: { onClose: () => void }) {
  return (
    <Dialog data-place-setup="server" size="list" title={t("vpsLink.add")} description={t("placeSetup.own.sub")} onClose={onClose}>
      <OwnServerSetup onClose={onClose} />
    </Dialog>
  );
}

export function OwnServerSetup({ inline, onClose }: { inline?: boolean; onClose: () => void }) {
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "address" | "code" | null; text: string } | null>(null);
  const linked = /#code=/.test(address);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const made = pairingLink(address, linked ? "" : code);
    if ("error" in made) { setError({ field: made.error === "code" ? "code" : "address", text: t(made.error === "code" ? "placeSetup.badCode" : made.error === "serverLocal" ? "placeSetup.serverLocal" : "placeSetup.badAddress") }); return; }
    setBusy(true);
    setError(null);
    try {
      if (await window.takoDesktop?.workspaces?.add?.("link", made.link) !== false) onClose();
    } catch (cause) {
      setError({ field: null, text: message(cause) });
    } finally {
      setBusy(false);
    }
  };
  if (!window.takoDesktop?.workspaces?.add) return <p data-setup-method="none" className={cn("m-0", inline ? "px-3.5 text-label text-ink-secondary max-sm:px-4" : RUNNING_WORDS)}>{t("placeSetup.own.desktopOnly")}</p>;
  const steps = [
    { text: t("placeSetup.own.install"), line: serverInstallCommand(window.takoDesktop.app?.version ?? "") },
    { text: t("placeSetup.own.serve"), line: "tako service install --tailscale" },
    { text: t("placeSetup.own.pair"), line: "tako pair --label desktop" },
  ];
  const fields = <>
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1"><span className={FIELD_LABEL}>{t("placeSetup.addressLabel")}</span>
        <TextField data-autofocus="" data-setup-address="" value={address} disabled={busy} onValueChange={(next) => { setAddress(next); setError(null); }}
          placeholder="https://my-server.tailnet.ts.net" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
          wrong={error?.field === "address"} aria-describedby={error?.field === "address" ? "setup-error setup-address-hint" : "setup-address-hint"} />
      </label>
      <span id="setup-address-hint" className="px-2.5 text-small text-ink-secondary drawer:px-(--field-x,16px)">{t("placeSetup.addressHint")}</span>
    </div>
    {!linked && <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1"><span className={FIELD_LABEL}>{t("placeSetup.codeLabel")}</span>
        <TextField data-setup-code="" value={code} disabled={busy} onValueChange={(next) => { setCode(next); setError(null); }}
          placeholder="ABCD-2345-EFGH" autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false}
          wrong={error?.field === "code"} aria-describedby={error?.field === "code" ? "setup-error setup-code-hint" : "setup-code-hint"} />
      </label>
      <span id="setup-code-hint" className="px-2.5 text-small text-ink-secondary drawer:px-(--field-x,16px)">{t("placeSetup.codeHint")}</span>
    </div>}
    {error && <Problem id="setup-error" className="wrap-anywhere">{error.text}</Problem>}
  </>;
  const rows = <>
    {steps.map((step, index) => <CopyRow key={index} title={`${index + 1}. ${step.text}`} text={step.line} multiline copyLabel={t("vpsLink.copyAria")} />)}
    <NoteRow>{`4. ${t("placeSetup.own.paste")}`}</NoteRow>
  </>;
  return <form data-place-setup-way="address" noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
    {inline ? <>
      <PageIntro>{t("placeSetup.own.sub")}</PageIntro>
      <Card>{rows}<div className={fieldRowCls}>{fields}</div></Card>
    </> : <SettingsLook><Card>{rows}</Card><div className="flex flex-col gap-3">{fields}</div></SettingsLook>}
    <div className={cn("flex justify-start", DRAWER_STUCK_ACTIONS)}><Button type="submit" look="primary" busy={busy} busyLabel={t("placeSetup.connecting")} disabled={!address.trim()}>{t("placeSetup.connect")}</Button></div>
  </form>;
}
