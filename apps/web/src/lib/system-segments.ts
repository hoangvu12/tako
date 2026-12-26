import type { ReactNode, RefObject } from "react";
import { useSystemControl } from "./system-control";

export function useSystemSegments<V extends string>(control: RefObject<HTMLElement | null>, { options, value, plain, ...shown }: {
  options: readonly { value: V; label: ReactNode; disabled?: boolean }[];
  value: string | null | undefined;
  plain: boolean;
  selected: number;
  label?: string;
  disabled?: boolean;
}, onPick: (value: V) => void) {
  return useSystemControl(control, plain ? { kind: "segmented", items: options.map((option) => option.label as string), ...shown } : null, (index) => {
    const option = typeof index === "number" ? options[index] : undefined;
    if (option && !option.disabled && option.value !== value) onPick(option.value);
  });
}
