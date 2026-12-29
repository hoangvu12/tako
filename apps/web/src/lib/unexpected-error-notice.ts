import { useEffect } from "react";

import { say } from "@/components/molecules/Toasts";
import { t } from "@/lib/i18n";

export function useUnexpectedErrorNotice(): void {
  useEffect(() => {
    const desktop = window.takoDesktop?.unexpectedError;
    if (!desktop) return;
    const look = async () => {
      if (await desktop.take()) say(t("notices.unexpectedError"), { kind: "unexpected-error", tone: "error" });
    };
    void look();
    return desktop.onHappened(() => void look());
  }, []);
}
