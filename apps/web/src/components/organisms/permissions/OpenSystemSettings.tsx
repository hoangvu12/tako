import { createElement, Fragment, type ReactNode } from "react";
import { TextButton } from "@/components/atoms/TextButton";
import { t } from "@/lib/i18n";

export function OpenSystemSettings({ pane }: { pane: "mic" | "speech" }) {
  const open = typeof window === "undefined" ? undefined : window.takoDesktop?.permOpenSettings;
  if (typeof open !== "function") return null;
  return (
    <TextButton data-open-system-settings={pane} onClick={() => void open(pane).catch(() => {})}>{t("permissions.openSystemSettings")}</TextButton>
  );
}

export function withOpenSettings(text: string, pane: "mic" | "speech"): ReactNode {
  return createElement(Fragment, null, text, " ", createElement(OpenSystemSettings, { pane }));
}
