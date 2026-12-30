import { type ReactNode, createContext } from "react";

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  label?: string;
  children: ReactNode;
  full?: boolean;
  back?: () => void;
  trailing?: ReactNode;
  bodyClassName?: string;
  flush?: boolean;
  recede?: boolean;
  layerClassName?: string;
}

export const SheetStack = createContext<{ back: () => void } | null>(null);
