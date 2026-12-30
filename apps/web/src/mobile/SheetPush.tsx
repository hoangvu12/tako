import type { ReactNode } from "react";
import { StaysOff } from "@/components/molecules/StaysOff";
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
  webBarActions?: ReactNode;
  swipeBack?: boolean;
  onBack?: () => void;
  contentRef?: (el: HTMLDivElement | null) => void;
  childrenHandleOffline?: boolean;
}

export function SheetPush({ childrenHandleOffline = false, children, ...rest }: SheetPushProps) {
  return <WebSheetPush {...rest}>{childrenHandleOffline ? children : <StaysOff>{children}</StaysOff>}</WebSheetPush>;
}
