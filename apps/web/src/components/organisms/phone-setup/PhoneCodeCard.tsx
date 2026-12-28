import type { ReactNode } from "react";
import { CircleAlert, Clock } from "@/icons";
import { Button, ButtonLink } from "@/components/atoms/Button";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { ANDROID_APP_URL } from "@/mobile/connection/phone-update";
import { PairingQr } from "./PairingQr";
import type { PhoneLink } from "./use-phone-link";

export const phoneWordsCls = "text-(length:--text-label)/(--text-label--line-height)";
const PHONE_ACCESS_COMMAND = "tako setup";

function QrTile({ value }: { value: string | null }) {
  return (
    <div role="img" aria-label={t("settings.mobile.qr")} aria-busy={!value} data-phone-qr={value ?? ""} className="flex size-[256px] shrink-0 items-center justify-center rounded-[16px] bg-white p-4">
      {value ? <PairingQr value={value} size={224} level="L" includeMargin={false} bgColor="#ffffff" fgColor="#000000" shapeRendering="crispEdges" aria-hidden="true" />
        : <span className="size-[224px] animate-pulse rounded-[8px] bg-[#1b1b1f]/[0.06] motion-reduce:animate-none" />}
    </div>
  );
}

const INSTEAD_OF_THE_CODE = "flex w-full flex-1 flex-col items-center justify-center gap-3 text-center";
const FAILED = <CircleAlert size={24} className="text-danger" />;

function AccessCommand({ onRetry }: { onRetry: () => void }) {
  const command = useCopyFeedback(PHONE_ACCESS_COMMAND);
  return (
    <div data-pairing-unreachable="" className={INSTEAD_OF_THE_CODE}>
      {FAILED}
      <p role="alert" className={cn(phoneWordsCls, "m-0 max-w-[320px] text-pretty text-ink-secondary")}>{t("settings.phone.unreachable")}</p>
      <code className="select-all rounded-field bg-fill px-3 py-1.5 font-mono text-label text-ink">{PHONE_ACCESS_COMMAND}</code>
      <div className="flex items-center gap-2">
        <Button data-phone-access-copy="" onClick={command.copy}>
          <SteadyLabel words={[t("settings.phone.commandCopied"), t("settings.phone.copyCommand")]}>{t(command.state === "copied" ? "settings.phone.commandCopied" : "settings.phone.copyCommand")}</SteadyLabel>
        </Button>
        <Button look="quiet" data-phone-new-code="" onClick={onRetry}>{t("settings.phone.tryAgain")}</Button>
      </div>
    </div>
  );
}

function Notice({ art, action, onAction, role, children, ...rest }: { art: ReactNode; action: string; onAction: () => void; role: "alert" | "status"; children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <div {...rest} className={INSTEAD_OF_THE_CODE}>
      {art}
      <p role={role} className={cn(phoneWordsCls, "m-0 max-w-[300px] text-pretty text-ink-secondary")}>{children}</p>
      <Button data-phone-new-code="" onClick={onAction}>{action}</Button>
    </div>
  );
}

function CodeToScan({ link, onNewCode }: { link: PhoneLink; onNewCode: () => void }) {
  const copied = useCopyFeedback(link.qr ?? "");
  return <>
    <QrTile value={link.qr} />
    <div className="mt-4 flex min-h-11 items-center justify-center">
      <Button look="quiet" data-phone-new-code="" onClick={onNewCode} disabled={link.busy || !link.qr}>{t("settings.mobile.newCode")}</Button>
      <Button look="quiet" data-phone-copy="" onClick={copied.copy} disabled={!link.qr}>
        <SteadyLabel words={[t("settings.mobile.copied"), t("settings.mobile.copyLink")]}>
          {t(copied.state === "copied" ? "settings.mobile.copied" : copied.state === "failed" ? "common.copyFailed" : "settings.mobile.copyLink")}
        </SteadyLabel>
      </Button>
    </div>
    <div role="status" className="mt-2 flex w-full flex-col items-center gap-0.5 text-center">
      <span className="flex items-center gap-2 text-label text-ink-secondary">
        <span aria-hidden="true" className="funnel-wait inline-block size-1.5 shrink-0 rounded-full bg-ink-secondary" />{t("mobile.desktop.waiting")}
      </span>
      <span className="min-h-4 text-small text-ink-tertiary">{link.timeLeft || " "}</span>
    </div>
  </>;
}

export function PhoneCodeCard({ link, error }: { link: PhoneLink; error: string | null }) {
  const again = () => void link.make();
  const unreachable = error !== null ? link.unreachable : null;
  return (
    <div data-phone-card="" className="flex min-h-[408px] w-full flex-col items-center rounded-open-card bg-ink/[0.035] p-6">
      {unreachable === "server" ? <AccessCommand onRetry={again} />
        : error !== null ? <Notice data-pairing-failed="" art={FAILED} role="alert" action={t("settings.phone.tryAgain")} onAction={again}>{unreachable === "computer" ? t("settings.phone.computerUnreachable") : error}</Notice>
        : link.expired ? <Notice data-phone-expired="" art={<Clock size={24} className="text-ink-secondary" />} role="status" action={t("settings.mobile.newCode")} onAction={again}>{t("settings.mobile.expired")}</Notice>
        : <CodeToScan link={link} onNewCode={again} />}
    </div>
  );
}

function Step({ n, children, end }: { n: number; children: ReactNode; end?: ReactNode }) {
  return (
    <li className="flex min-h-11 min-w-0 items-center gap-3">
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.07] text-small font-medium text-ink">{n}</span>
      <span className={cn(phoneWordsCls, "min-w-0 flex-1 text-pretty text-ink")}>{children}</span>
      {end}
    </li>
  );
}

export function PhoneSteps() {
  return (
    <ol data-phone-steps="" className="m-0 flex w-full list-none flex-col p-0 px-2">
      <Step n={1} end={<ButtonLink data-phone-apk="" look="primary" href={ANDROID_APP_URL} target="_blank" rel="noreferrer" aria-label={t("settings.phone.apkLabel")}>{t("settings.phone.apk")}</ButtonLink>}>
        {t("settings.phone.getAndroid")}
      </Step>
      <Step n={2}>{t("settings.phone.open")}</Step>
    </ol>
  );
}
