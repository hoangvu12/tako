import type { CSSProperties, ReactNode } from "react";
import { Button, type ButtonProps } from "@ui-sdk/react/button";

export type BareButtonProps = Omit<ButtonProps, "children" | "className" | "style" | "render" | "debug" | "focusableWhenDisabled" | "pendingAnnouncement"> & {
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
};

export function BareButton(button: BareButtonProps) {
  return <Button {...button} />;
}
