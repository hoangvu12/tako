import type { ReactNode } from "react";
import { useChrome } from "./chrome";
import type { SheetAction } from "./sheet/sheet-props";
import { StaysOff } from "@/components/molecules/StaysOff";
import { NativeSheetPush } from "./sheet/NativeSheetPush";
import { WebSheetPush } from "./sheet/WebSheetPush";

export interface SheetPushProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  label?: string;
  children: ReactNode;
  pageId?: string;
  bodyClassName?: string;
  flush?: boolean;
  bare?: boolean;
  actions?: SheetAction[];
  webBarActions?: ReactNode;
  primaryAction?: { label: string; role?: "done" | "confirm"; disabled?: boolean; onPress: () => void };
  swipeBack?: boolean;
  onBack?: () => void;
  contentRef?: (el: HTMLDivElement | null) => void;
  childrenHandleOffline?: boolean;
}

export function SheetPush({ childrenHandleOffline = false, children, ...rest }: SheetPushProps) {
  const chrome = useChrome();
  const props = { ...rest, children: childrenHandleOffline ? children : <StaysOff>{children}</StaysOff> };
  if (chrome?.beginPush && chrome.commitPush && chrome.popPage) {
    return <NativeSheetPush chrome={chrome} {...props} />;
  }
  return <WebSheetPush {...props} />;
}
