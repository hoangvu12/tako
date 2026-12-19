// Add a place, without leaving where the person is: dusk cloud (the buying sheet), or a server of their own, installed
// from the release and connected straight to its address with the link `duskbot pair` prints.
import { useState, type FormEvent } from "react";
import { Building2, Loader2, UserRound } from "../icons";
import type { RailAddChoices } from "../../electron/cloud-rail.mjs";
import { track } from "@/lib/analytics";
import { sellsDuskCloud } from "@/lib/cloud-sales";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { pairingLink, serverInstallCommand } from "@/lib/place-setup";
import { usePlaces } from "@/lib/places";
import { AddCloudFlow } from "./cloud-buy/AddCloudFlow";
import { NewOrganization } from "./cloud-buy/NewOrganization";
import { BackLink, Checklist, Heading, Tag } from "./cloud-buy/parts";
import { Choice, RailSheet } from "./PlaceAddSheet";
import { message } from "./vps-link/parts";
import { Icon } from "./Icon";
import "../styles/place-setup.css";

export type PlaceSetupView = "choose" | "server" | "cloud" | "organization";
type View = PlaceSetupView;

const QUIET = "-ms-1 inline-flex min-h-8 items-center gap-1.5 self-start rounded-full px-1 text-[13px] leading-[18px] text-ink-secondary transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none";
const BODY = "flex flex-col gap-5 px-[30px] pb-[26px] pt-7";
const INLINE = "flex flex-col gap-5";
const depth = (view: View) => (view === "choose" ? 0 : 1);

/** The one sheet for adding a place, from the rail's ＋, the places hub, the switcher and Settings (it never reads the
 * app's store, so the window's own rail can draw it too). `choices`: main's offer for the rail (a new organization,
 * another account); `onBuy`: buying a first dusk cloud; `onServer`: the rail hands a server of one's own to the app
 * window's sheet, which has the setup's whole flow; `connect`: a server of theirs signed in to their account but not
 * connected to this app yet; `start`: the screen it opens on. */
export function PlaceSetup({ onClose, start, choices, onAccount, onBuy, onServer, connect }: {
  onClose: () => void; start?: PlaceSetupView; choices?: RailAddChoices; onAccount?: () => void; onBuy?: () => void; onServer?: () => void; connect?: string;
}) {
  const rail = usePlaces();
  const canBuy = sellsDuskCloud() && (choices ? choices.cloud : Boolean(window.duskDesktop?.cloudAccount)) && window.duskDesktop?.remoteClient?.active !== true;
  const organization = choices?.organization === true;
  const account = choices?.account === true && Boolean(onAccount);
  const server = choices ? choices.link || choices.address === true : true;
  const first = canBuy || organization || account || !server;
  // a new organization as the only thing to add opens at once
  const only = organization && !canBuy && !account && !server;
  const [view, setViewNow] = useState<View>(start ?? (connect ? "server" : only ? "organization" : first ? "choose" : "server"));
  const [wide, setWide] = useState(false);
  // which side the step came from, so it slides in from there
  const [from, setFrom] = useState<"next" | "back">("next");
  const setView = (next: View) => { setFrom(depth(next) < depth(view) ? "back" : "next"); setViewNow(next); };
  const step = (kind: string) => { if (choices) track("rail_add", { step: kind }); };
  const cloud = () => {
    step("cloud");
    // someone with a cloud already buys another one here; a first one is bought on this computer's own sheet
    if (rail.places.some((place) => place.kind === "cloud")) { setView("cloud"); return; }
    onClose();
    onBuy?.();
  };
  const firstCloud = () => { onClose(); void window.duskDesktop?.workspaces?.add?.("cloud").catch(() => {}); };
  const back = (to: View) => () => setView(to);
  return <RailSheet above wide={view === "cloud" && wide} focusKey={view} onClose={onClose}>
    <div key={view} data-place-setup={view} data-from={from} className="place-step">
      {view === "choose" && <div className={BODY}>
        <Heading title={t("placeSetup.title")} />
        <div className="flex flex-col gap-3 sm:flex-row">
          {canBuy && <Choice kind="cloud" art icon={<Icon name="cloud" size={24} className="text-ink-secondary" />} title={t("rail.buy")} sub={t("placeSetup.cloudSub")} tag={t("rail.recommended")} onClick={cloud} />}
          {server && <Choice kind="server" art icon={<Icon name="server" size={24} className="text-ink-secondary" />} title={t("placeSetup.server")} sub={t("placeSetup.serverSub")} onClick={() => { step("server"); if (onServer) { onClose(); onServer(); } else setView("server"); }} />}
        </div>
        {(organization || account) && <div className="-mt-1 flex flex-wrap gap-x-4">
          {organization && <button type="button" data-place-add-choice="organization" className={QUIET} onClick={() => setView("organization")}>
            <Building2 size={15} strokeWidth={1.5} aria-hidden="true" />{t("rail.org")}
          </button>}
          {account && <button type="button" data-place-add-choice="account" className={QUIET} onClick={() => onAccount!()}>
            <UserRound size={15} strokeWidth={1.5} aria-hidden="true" />{t("accounts.add")}
          </button>}
        </div>}
      </div>}
      {view === "server" && <OwnServerSetup title={connect ? t("rail.connectTitle", { name: connect }) : undefined} onBack={first && !connect ? back("choose") : undefined} onClose={onClose} />}
      {view === "cloud" && <AddCloudFlow onClose={onClose} onFirstCloud={firstCloud} onWide={setWide} onBack={back("choose")} />}
      {view === "organization" && <NewOrganization onClose={onClose} onBack={only ? null : back("choose")} />}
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

const FIELD = "w-full rounded-lg border border-transparent bg-inset px-3 py-2 text-[14px] font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus/60";

/** A server of one's own: three commands to run there, then the link `duskbot pair` printed. `onBack` absent: drawn
 * inline on a page that has its own title and way back. */
export function OwnServerSetup({ title, onBack, onClose }: { title?: string; onBack?: () => void; onClose: () => void }) {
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
      if (await window.duskDesktop?.workspaces?.add?.("link", made.link) !== false) onClose();
    } catch (cause) {
      setError({ field: null, text: message(cause) });
    } finally {
      setBusy(false);
    }
  };
  if (!window.duskDesktop?.workspaces?.add) return <p data-setup-method="none" className={cn(onBack ? BODY : INLINE, "text-[13px] leading-[18px] text-ink-secondary")}>{t("placeSetup.own.desktopOnly")}</p>;
  const steps = [
    { text: t("placeSetup.own.install"), line: serverInstallCommand(window.duskDesktop.app?.version ?? "") },
    { text: t("placeSetup.own.serve"), line: "duskbot service install --tailscale" },
    { text: t("placeSetup.own.pair"), line: "duskbot pair --label desktop" },
  ];
  return <form data-place-setup-way="address" noValidate onSubmit={(event) => void submit(event)} className={onBack ? BODY : INLINE}>
    {onBack && <BackLink label={t("rail.back")} onClick={onBack} />}
    {onBack || title ? <Heading title={title ?? t("vpsLink.add")} sub={t("placeSetup.own.sub")} /> : <p className="text-[14px] leading-5 text-ink-secondary [text-wrap:pretty]">{t("placeSetup.own.sub")}</p>}
    <ol data-setup-steps="" className="flex list-none flex-col gap-3 text-[13px] leading-[18px] text-ink-secondary">
      {steps.map((step, index) => <li key={index} className="flex flex-col gap-1.5">
        <span className="flex gap-2"><span aria-hidden="true" className="w-3 shrink-0 tabular-nums text-ink-tertiary">{index + 1}</span><span className="[text-wrap:pretty]">{step.text}</span></span>
        <CopyLine text={step.line} label={t("vpsLink.copyAria")} />
      </li>)}
      <li className="flex gap-2"><span aria-hidden="true" className="w-3 shrink-0 tabular-nums text-ink-tertiary">4</span><span className="[text-wrap:pretty]">{t("placeSetup.own.paste")}</span></li>
    </ol>
    <label className="flex flex-col gap-1.5 text-[13px] text-ink">{t("placeSetup.addressLabel")}
      <input data-autofocus="" data-setup-address="" value={address} disabled={busy} onChange={(event) => { setAddress(event.target.value); setError(null); }}
        placeholder="https://my-server.tailnet.ts.net" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
        aria-invalid={error?.field === "address" || undefined} aria-describedby={error?.field === "address" ? "setup-error setup-address-hint" : "setup-address-hint"} className={FIELD} />
      <span id="setup-address-hint" className="text-[12px] leading-4 text-ink-secondary">{t("placeSetup.addressHint")}</span>
    </label>
    {!linked && <label className="flex flex-col gap-1.5 text-[13px] text-ink">{t("placeSetup.codeLabel")}
      <input data-setup-code="" value={code} disabled={busy} onChange={(event) => { setCode(event.target.value); setError(null); }}
        placeholder="ABCD-2345-EFGH" autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false}
        aria-invalid={error?.field === "code" || undefined} aria-describedby={error?.field === "code" ? "setup-error setup-code-hint" : "setup-code-hint"} className={cn(FIELD, "font-mono")} />
      <span id="setup-code-hint" className="text-[12px] leading-4 text-ink-secondary">{t("placeSetup.codeHint")}</span>
    </label>}
    {error && <p id="setup-error" role="alert" className="text-[13px] leading-[18px] text-danger [overflow-wrap:anywhere]">{error.text}</p>}
    <div><button type="submit" disabled={busy || !address.trim()} className="ui-button ui-button-primary inline-flex items-center gap-2">
      {busy && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}{busy ? t("placeSetup.connecting") : t("placeSetup.connect")}
    </button></div>
  </form>;
}
