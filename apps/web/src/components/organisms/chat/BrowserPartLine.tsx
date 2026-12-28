import { useState } from "react";
import { useDeviceApi } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { BrowserPart } from "@/lib/browser-part";
import { TextButton } from "@/components/atoms/TextButton";
import { InstallBusy } from "@/components/organisms/engines/SignInPill";
import { Problem } from "@/components/molecules/Problem";

export function BrowserPartLine({ part }: { part: BrowserPart }) {
  const api = useDeviceApi();
  const [asked, setAsked] = useState(false);
  const [retryFailed, setRetryFailed] = useState<string | null>(null);
  if (part.phase === "failed") {
    return (
      <div data-browser-part="failed" className="flex flex-col items-start gap-1">
        <p role="status" className="m-0 text-label text-ink-secondary">{t("chat.browserPart.failed")}</p>
        <TextButton className="-ms-1.5" busy={asked} onClick={() => {
          setAsked(true);
          setRetryFailed(null);
          void api("/api/browser-engine/install", { method: "POST" })
            .catch((cause: unknown) => setRetryFailed(friendlyError(cause, t("chat.browserPart.retryFailed"))))
            .finally(() => setAsked(false));
        }}>{t("chat.browserPart.retry")}</TextButton>
        <Problem at="inline">{retryFailed}</Problem>
      </div>
    );
  }
  return (
    <div data-browser-part={part.phase}>
      <InstallBusy align="start" label={t("chat.browserPart.getting")} progress={{ phase: part.phase, received: part.received, total: part.total }} />
    </div>
  );
}
