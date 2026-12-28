import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";

import { Button } from "@/components/atoms/Button";
import { useOff } from "@/components/atoms/off";
import { useOffReason } from "./StaysOff";
import { t } from "@/lib/i18n";
import { plainDialogText, systemDialogs } from "@/lib/system-dialog";
import type { Bot } from "@/state/store";
import { Window, WindowPresence } from "./Window";
import { DRAWER_ACTIONS } from "./drawer-look";
import { cn } from "@/lib/cn";

export type ConfirmTone = "danger" | "neutral";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  onCancel: () => void;
  onConfirm: () => void;
  alternative?: { label: string; onClick: () => void };
  pending?: boolean;
  offWithDeviceOf?: Pick<Bot, "device" | "deviceOffline">;
  art?: ReactNode;
  onClosed?: () => void;
}

function useOffFor(of: ConfirmDialogProps["offWithDeviceOf"]): { off: boolean; reason: string | null } {
  const around = useOff();
  const reason = useOffReason();
  return of?.deviceOffline ? { off: true, reason: t("otherDevice.offline.row", { device: of.device?.name ?? "" }) } : { off: around, reason };
}

export const ConfirmDialog = memo(function ConfirmDialog(props: ConfirmDialogProps) {
  const nativeBody = systemDialogs() ? plainDialogText(props.body) : null;
  if (nativeBody !== null) {
    return <NativeConfirmDialog {...props} message={nativeBody} />;
  }
  return <WebConfirmDialog {...props} />;
}, (prev, next) => !prev.open && !next.open);

function NativeConfirmDialog(props: ConfirmDialogProps & { message: string }) {
  const { open } = props;
  const latest = useRef(props);
  latest.current = props;
  const presented = useRef(false);
  const off = useRef(false);
  off.current = useOffFor(props.offWithDeviceOf).off;

  useEffect(() => {
    if (!open) {
      presented.current = false;
      return;
    }
    if (presented.current) return;
    const dialogs = systemDialogs();
    if (!dialogs) return;
    presented.current = true;
    let alive = true;
    const { title, message, confirmLabel, cancelLabel, tone = "danger", alternative } = latest.current;
    void dialogs.alert({
      title,
      message: message.trim() || undefined,
      confirmLabel,
      cancelLabel: cancelLabel ?? t("common.cancel"),
      alternativeLabel: alternative?.label,
      tone,
    }).then((outcome) => {
      if (!alive) return;
      if (off.current) latest.current.onCancel();
      else if (outcome === "confirm") latest.current.onConfirm();
      else if (outcome === "alternative") latest.current.alternative?.onClick();
      else latest.current.onCancel();
      latest.current.onClosed?.();
    });
    return () => { alive = false; };
  }, [open]);

  return null;
}

function WebConfirmDialog({ open, onClosed, ...question }: ConfirmDialogProps) {
  return <WindowPresence onExitComplete={onClosed}>{open && <Question key="question" {...question} />}</WindowPresence>;
}

function Question({ title, body, confirmLabel, cancelLabel = t("common.cancel"), tone = "danger", onCancel, onConfirm, alternative, pending = false, art, offWithDeviceOf }: Omit<ConfirmDialogProps, "open" | "onClosed">) {
  const { off, reason } = useOffFor(offWithDeviceOf);
  const safest = useRef<HTMLButtonElement>(null);
  const [tookAlternative, setTookAlternative] = useState(false);
  const waits = pending || off;
  const danger = tone === "danger";
  useEffect(() => { if (!waits) safest.current?.focus({ preventScroll: true }); }, [waits]);
  return (
    <Window size="question" role="alertdialog" dismissible={!pending} onClose={onCancel} initialFocus={() => (waits ? null : safest.current)} aria-busy={pending} data-tone={tone} data-settings-look="simple">
      <div className="flex min-h-0 flex-col gap-1 overflow-y-auto px-6 pb-1 pt-5 drawer:px-5 drawer:pb-0 drawer:pt-5.25">
        {art && <div aria-hidden="true" data-confirm-art="" className="mb-2 flex pt-1 drawer:mb-2.5 drawer:pt-0 drawer:[&>svg]:size-7">{art}</div>}
        <DialogTitle className="m-0 min-w-0 text-lead font-medium text-ink drawer:text-[20px] drawer:font-semibold drawer:leading-[26px]">{title}</DialogTitle>
        {body && <DialogDescription render={<div />} className="text-label text-ink-secondary text-pretty drawer:mt-1.5 drawer:text-lead">{body}</DialogDescription>}
        {reason && <p role="status" className="m-0 text-label text-ink-secondary drawer:text-lead">{reason}</p>}
      </div>
      <div className={cn("flex shrink-0 flex-wrap justify-end gap-2 px-6 pb-5 pt-3", DRAWER_ACTIONS, "drawer:flex-nowrap drawer:pt-6")}>
        <Button ref={danger ? safest : undefined} disabled={pending} onClick={onCancel} className="flex-1">{cancelLabel}</Button>
        {alternative && <Button data-confirm-alternative="" disabled={waits} busy={pending && tookAlternative} onClick={() => { setTookAlternative(true); alternative.onClick(); }} className="flex-1">{alternative.label}</Button>}
        <Button ref={danger ? undefined : safest} look={danger ? "danger" : "primary"} disabled={waits} busy={pending && !tookAlternative} onClick={() => { setTookAlternative(false); onConfirm(); }} className="flex-1">{confirmLabel}</Button>
      </div>
    </Window>
  );
}

export type ConfirmRequest = Pick<ConfirmDialogProps, "title" | "body" | "confirmLabel" | "cancelLabel" | "tone" | "art">;

export function askConfirm(request: ConfirmRequest): Promise<boolean> {
  const dialogs = systemDialogs();
  if (dialogs) {
    const message = plainDialogText(request.body);
    if (message !== null) {
      return dialogs.alert({
        title: request.title,
        message: message.trim() || undefined,
        confirmLabel: request.confirmLabel,
        cancelLabel: request.cancelLabel ?? t("common.cancel"),
        tone: request.tone ?? "danger",
      }).then((outcome) => outcome === "confirm");
    }
  }
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const closed = () => queueMicrotask(() => { root.unmount(); host.remove(); });
    const answer = (value: boolean) => {
      resolve(value);
      root.render(<ConfirmDialog open={false} {...request} onCancel={() => {}} onConfirm={() => {}} onClosed={closed} />);
    };
    root.render(<ConfirmDialog open {...request} onCancel={() => answer(false)} onConfirm={() => answer(true)} />);
  });
}
