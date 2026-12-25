import { useState, type FormEvent } from "react";
import { Loader2 } from "../icons";
import type { RailAddChoices } from "../../../desktop/cloud-rail.mjs";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { pairingLink, serverInstallCommand } from "@/lib/place-setup";
import { BackLink, Heading } from "./cloud-buy/parts";
import { Card, CopyRow, fieldRowCls, NoteRow } from "./ListRows";
import { fieldLabelCls, textFieldCls } from "./ui/GrokDialog";
import { SteadyLabel } from "./ui/SteadyLabel";
import { Choice, RailSheet } from "./PlaceAddSheet";
import { ipcErrorText } from "@/lib/plain-error";
import { Icon } from "./Icon";
import "../styles/place-setup.css";

export type PlaceSetupView = "choose" | "server";
type View = PlaceSetupView;

const BODY = "flex flex-col gap-5 px-[30px] pb-[26px] pt-7";
const INLINE = "flex flex-col gap-5";
const depth = (view: View) => (view === "choose" ? 0 : 1);

export function PlaceSetup({ onClose, start, choices, onServer, connect }: {
  onClose: () => void; start?: PlaceSetupView; choices?: RailAddChoices; onServer?: () => void; connect?: string;
}) {
  const server = choices ? choices.link || choices.address === true : true;
  const first = !server;
  const [view, setViewNow] = useState<View>(start ?? (connect ? "server" : first ? "choose" : "server"));
  // which side the step came from, so it slides in from there
  const [from, setFrom] = useState<"next" | "back">("next");
  const setView = (next: View) => { setFrom(depth(next) < depth(view) ? "back" : "next"); setViewNow(next); };
  const back = (to: View) => () => setView(to);
  return <RailSheet above focusKey={view} onClose={onClose}>
    <div key={view} data-place-setup={view} data-from={from} className="place-step">
      {view === "choose" && <div className={BODY}>
        <Heading title={t("placeSetup.title")} />
        <div className="flex flex-col gap-3 sm:flex-row">
          {server && <Choice kind="server" art icon={<Icon name="server" size={24} className="text-ink-secondary" />} title={t("placeSetup.server")} sub={t("placeSetup.serverSub")} onClick={() => { if (onServer) { onClose(); onServer(); } else setView("server"); }} />}
        </div>
      </div>}
      {view === "server" && <OwnServerSetup title={connect ? t("rail.connectTitle", { name: connect }) : undefined} onBack={first && !connect ? back("choose") : undefined} onClose={onClose} />}
    </div>
  </RailSheet>;
}

/** A command on an inset strip, all of it shown, with its copy button: a short one on one line, a long one wrapped. */
function CopyLine({ text, label }: { text: string; label: string }) {
  const { state, copy } = useCopyFeedback(text);
  const oneLine = text.length <= 64;
  return <div className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-[12px] bg-inset py-1.5 pe-1.5 ps-3.5">
    <code data-setup-command="" className={`min-w-0 flex-1 select-all py-1 font-mono leading-[18px] text-ink ${oneLine ? "overflow-x-auto whitespace-nowrap text-[12px]" : "text-[13px] [overflow-wrap:anywhere]"}`}>{text}</code>
    <button type="button" onClick={copy} aria-label={state === "copied" ? t("vpsLink.copied") : label}
      className="ui-button ui-button-pill inline-flex h-8 shrink-0 items-center px-3.5 text-[13px]">
      {state === "copied" ? t("vpsLink.copied") : state === "failed" ? t("common.copyFailed") : t("vpsLink.copy")}
    </button>
  </div>;
}

export function OwnServerSetup({ inline, title, onBack, onClose }: { inline?: boolean; title?: string; onBack?: () => void; onClose: () => void }) {
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "address" | "code" | null; text: string } | null>(null);
  // a whole pairing link carries its code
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
      setError({ field: null, text: ipcErrorText(cause) ?? String(cause) });
    } finally {
      setBusy(false);
    }
  };
  if (!window.takoDesktop?.workspaces?.add) return <p data-setup-method="none" className={cn(inline ? "m-0 px-3.5 max-sm:px-4" : BODY, "text-[13px] leading-[18px] text-ink-secondary")}>{t("placeSetup.own.desktopOnly")}</p>;
  const steps = [
    { text: t("placeSetup.own.install"), line: serverInstallCommand(window.takoDesktop.app?.version ?? "") },
    { text: t("placeSetup.own.serve"), line: "tako service install --tailscale" },
    { text: t("placeSetup.own.pair"), line: "tako pair --label desktop" },
  ];
  const fields = <>
    <label className="flex flex-col gap-1"><span className={fieldLabelCls}>{t("placeSetup.addressLabel")}</span>
      <input data-autofocus="" data-setup-address="" value={address} disabled={busy} onChange={(event) => { setAddress(event.target.value); setError(null); }}
        placeholder="https://my-server.tailnet.ts.net" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
        aria-invalid={error?.field === "address" || undefined} aria-describedby={error?.field === "address" ? "setup-error setup-address-hint" : "setup-address-hint"} className={textFieldCls} />
      <span id="setup-address-hint" className="px-2.5 text-[12px] leading-4 text-ink-secondary">{t("placeSetup.addressHint")}</span>
    </label>
    {!linked && <label className="flex flex-col gap-1"><span className={fieldLabelCls}>{t("placeSetup.codeLabel")}</span>
      <input data-setup-code="" value={code} disabled={busy} onChange={(event) => { setCode(event.target.value); setError(null); }}
        placeholder="ABCD-2345-EFGH" autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false}
        aria-invalid={error?.field === "code" || undefined} aria-describedby={error?.field === "code" ? "setup-error setup-code-hint" : "setup-code-hint"} className={cn(textFieldCls, "font-mono")} />
      <span id="setup-code-hint" className="px-2.5 text-[12px] leading-4 text-ink-secondary">{t("placeSetup.codeHint")}</span>
    </label>}
    {error && <p id="setup-error" role="alert" className="m-0 px-2.5 text-[12px] leading-4 text-danger [overflow-wrap:anywhere]">{error.text}</p>}
    <div><button type="submit" disabled={busy || !address.trim()} className="ui-button ui-button-primary inline-flex items-center gap-2">
      {busy && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}<SteadyLabel words={[t("placeSetup.connecting"), t("placeSetup.connect")]}>{busy ? t("placeSetup.connecting") : t("placeSetup.connect")}</SteadyLabel>
    </button></div>
  </>;
  if (inline) return <form data-place-setup-way="address" noValidate onSubmit={(event) => void submit(event)} className={INLINE}>
    <p className="m-0 px-3.5 max-sm:px-4 text-[12px] leading-4 text-ink-secondary [text-wrap:pretty]">{t("placeSetup.own.sub")}</p>
    <Card>
      {steps.map((step, index) => <CopyRow key={index} title={`${index + 1}. ${step.text}`} text={step.line} multiline copyLabel={t("vpsLink.copyAria")} />)}
      <NoteRow>{`4. ${t("placeSetup.own.paste")}`}</NoteRow>
      <div className={fieldRowCls}>{fields}</div>
    </Card>
  </form>;
  return <form data-place-setup-way="address" noValidate onSubmit={(event) => void submit(event)} className={BODY}>
    {onBack && <BackLink label={t("rail.back")} onClick={onBack} />}
    <Heading title={title ?? t("vpsLink.add")} sub={t("placeSetup.own.sub")} />
    <ol data-setup-steps="" className="flex list-none flex-col gap-3 text-[13px] leading-[18px] text-ink-secondary">
      {steps.map((step, index) => <li key={index} className="flex flex-col gap-1.5">
        <span className="flex gap-2"><span aria-hidden="true" className="w-3 shrink-0 tabular-nums text-ink-tertiary">{index + 1}</span><span className="[text-wrap:pretty]">{step.text}</span></span>
        <CopyLine text={step.line} label={t("vpsLink.copyAria")} />
      </li>)}
      <li className="flex gap-2"><span aria-hidden="true" className="w-3 shrink-0 tabular-nums text-ink-tertiary">4</span><span className="[text-wrap:pretty]">{t("placeSetup.own.paste")}</span></li>
    </ol>
    {fields}
  </form>;
}
