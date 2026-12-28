import type { CSSProperties } from "react";

export const compactSheetStyle = (width: number): CSSProperties => ({
  width: `min(${width}px, 100vw - 32px)`,
  height: "auto",
  maxHeight: "calc(100dvh - 2 * var(--dialog-edge, 16px))",
  alignSelf: "center",
  borderRadius: 14,
  background: "var(--settings-sheet)",
});

export const compactBackdropStyle: CSSProperties = { display: "block" };
