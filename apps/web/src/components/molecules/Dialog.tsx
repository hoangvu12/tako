import { useEffect, useState, type ReactNode } from "react";
import { usePresence } from "motion/react";
import { DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { useOff } from "@/components/atoms/off";
import { OffReason, StaysOff } from "./StaysOff";
import { cn } from "@/lib/cn";
import { phoneApp } from "@/lib/store-app";
import { plainDialogText } from "@/lib/system-dialog";
import { sheetsUp, useChrome } from "@/mobile/chrome";
import { Sheet } from "@/mobile/Sheet";
import { SheetPush } from "@/mobile/SheetPush";
import { InDrawer, Window, type WindowProps } from "./Window";
import { DRAWER_ACTIONS, RUNNING_WORDS } from "./drawer-look";
import { WindowClose } from "./WindowClose";
import "@/styles/settings.css";

const PHONE_SHEET_LEAVES_MS = 420;

interface FrameProps {
  title: ReactNode;
  description?: ReactNode;
  art?: ReactNode;
  banner?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  alwaysOnFooter?: ReactNode;
  footer?: ReactNode;
  nativeAction?: { label: string; role: "done" | "confirm"; disabled: boolean; onPress: () => void };
  fills?: boolean;
  children?: ReactNode;
}

export type DialogProps = FrameProps & Pick<WindowProps, "role" | "dismissible" | "closeOnOutsidePress" | "initialFocus" | "aria-describedby" | "onClose" | `data-${string}`> & { size?: WindowProps["size"] };

export function Dialog(props: DialogProps) {
  const chrome = useChrome();
  return phoneApp() && chrome ? <PhoneSheet {...props} /> : <FramedWindow {...props} />;
}

function PhoneSheet({ title, description, art, banner, leading, actions, alwaysOnFooter, footer, nativeAction, fills, children, dismissible = true, onClose, role: _role, size: _size, closeOnOutsidePress: _closeOnOutsidePress, initialFocus: _initialFocus, ...hooks }: DialogProps) {
  const [isPresent, leave] = usePresence();
  const off = useOff();
  const [pushesOnASheet] = useState(() => sheetsUp.system);
  const plainTitle = plainDialogText(title)?.trim() || undefined;
  const action = nativeAction && { ...nativeAction, disabled: nativeAction.disabled || (off && nativeAction.role !== "done") };
  const close = () => { if (dismissible) onClose(); };

  useEffect(() => {
    if (isPresent) return;
    const timer = window.setTimeout(() => leave?.(), PHONE_SHEET_LEAVES_MS);
    return () => window.clearTimeout(timer);
  }, [isPresent, leave]);

  const body = fills ? (
    <div {...hooks} data-presentation="sheet" className="flex min-h-0 flex-1 flex-col pb-[var(--m-kb,0px)] [--window-end:16px] [--window-page:var(--m-sheet-page)]">
      <InDrawer value>{children}</InDrawer>
    </div>
  ) : (
    <div {...hooks} data-presentation="sheet" className="flex flex-col gap-3 px-4 pb-8 pt-2 [--window-end:0px] [--window-page:var(--m-sheet-page)]">
      {banner}
      {art && <div className="flex justify-center pt-2">{art}</div>}
      {!plainTitle && <h2 className="m-0 text-title font-semibold text-ink">{title}</h2>}
      {description && <p className="m-0 text-lead text-ink-secondary text-pretty">{description}</p>}
      {(leading || actions) && <div className="flex flex-wrap items-center gap-2">{leading}{actions}</div>}
      <OffReason />
      <div className="flex flex-col gap-3"><InDrawer value><StaysOff>{children}</StaysOff></InDrawer></div>
      {(alwaysOnFooter || footer) && !action && <div className={cn("mt-2", DRAWER_ACTIONS)}>{alwaysOnFooter}<StaysOff>{footer}</StaysOff></div>}
    </div>
  );

  if (pushesOnASheet) {
    return (
      <SheetPush open={isPresent} onClose={close} title={plainTitle} pageId={String(hooks["data-panel-modal"] ?? "dialog")} primaryAction={action} flush={fills} childrenHandleOffline>
        {body}
      </SheetPush>
    );
  }
  return (
    <Sheet open={isPresent} onClose={close} title={plainTitle ?? title} actions={action && [{ ...action, key: "primary", title: action.label }]} full bodyClassName={fills ? "flex flex-col overflow-hidden" : undefined}>
      {body}
    </Sheet>
  );
}

function FramedWindow({ title, description, art, banner, leading, actions, alwaysOnFooter, footer, nativeAction: _nativeAction, fills, children, size = "form", dismissible = true, onClose, ...rest }: DialogProps) {
  const hasFooter = Boolean(alwaysOnFooter || footer);
  return (
    <Window {...rest} size={size} dismissible={dismissible} onClose={onClose} data-settings-sheet="" data-settings-look="simple" className="drawer:[--window-stays-under:var(--caption-top)]">
      {banner}
      <header className={cn("flex shrink-0 items-start gap-2 pb-1.5 pt-4", leading ? "ps-4" : "ps-6", banner ? "pe-6" : "pe-3", "drawer:min-h-13 drawer:px-4 drawer:pb-2 drawer:pt-1.5", !art && "drawer:items-center")}>
        {leading}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
          {art && <div className="w-full pt-1">{art}</div>}
          <DialogTitle className={cn("m-0 w-full min-w-0 truncate pt-1.5 text-lead font-medium text-ink drawer:whitespace-normal drawer:text-balance drawer:pt-0 drawer:text-title drawer:font-semibold", !leading && "ps-2.5 drawer:ps-1")}>{title}</DialogTitle>
        </div>
        {actions && <div className="flex min-h-8 shrink-0 items-center gap-1">{actions}</div>}
        <WindowClose look={banner ? "floating" : "quiet"} disabled={!dismissible} onClick={onClose} className={cn(banner && "absolute end-3 top-3")} />
      </header>
      {fills ? <StaysOff>{children}</StaysOff> : <div className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 pt-2 [--row-x:10px] [scrollbar-width:none]", "drawer:px-4 drawer:pt-0.5 drawer:[--row-x:16px]", hasFooter ? "pb-2" : "pb-4 drawer:pb-(--window-end)")}>
        {description && <DialogDescription className={cn("m-0 mb-3 text-pretty drawer:mb-4", RUNNING_WORDS)}>{description}</DialogDescription>}
        <OffReason />
        <StaysOff>{children}</StaysOff>
      </div>}
      {hasFooter && <div className={cn("flex shrink-0 items-center justify-end gap-2 px-6 pb-5 pt-3", DRAWER_ACTIONS)}>{alwaysOnFooter}<StaysOff>{footer}</StaysOff></div>}
    </Window>
  );
}
