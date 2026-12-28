import { type ReactNode, createContext } from "react";
import type { BarSearchConfig } from "../platform";

export interface SheetAction { key: string; label: string; symbol?: string; title?: string; role?: "done" | "confirm"; onPress: () => void; disabled?: boolean }

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  label?: string;
  children: ReactNode;
  full?: boolean;
  back?: () => void;
  trailing?: ReactNode;
  actions?: SheetAction[];
  bodyClassName?: string;
  flush?: boolean;
  systemBar?: boolean;
  search?: BarSearchConfig;
  recede?: boolean;
  layerClassName?: string;
}

export const SheetStack = createContext<{ back: () => void } | null>(null);
