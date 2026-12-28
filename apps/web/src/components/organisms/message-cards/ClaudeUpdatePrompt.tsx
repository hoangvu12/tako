import { useState } from "react";
import { Check, Copy, Download, RefreshCw, X } from "@/icons";

import { t } from "@/lib/i18n";
import { useCopyFeedback } from "@/lib/copy-text";
import { useDeviceApi } from "@/lib/other-device";
import { useStore, type InstanceInfo } from "@/state/store";
import { friendlyError } from "@/lib/plain-error";
import { Spinner } from "@/components/atoms/Spinner";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { Problem } from "@/components/molecules/Problem";

const UPDATE_COMMAND = "claude update";

type Phase =
  | { kind: "ask" }
  | { kind: "updating" }
  | { kind: "updated"; version: string }
  | { kind: "manual" }
  | { kind: "failed"; error: string };

export function ClaudeUpdatePrompt({
  instance,
  onRetry,
}: {
  instance: InstanceInfo;
  onRetry?: () => void;
}) {
  const { refreshInstances } = useStore();
  const api = useDeviceApi();
  const [phase, setPhase] = useState<Phase>({ kind: "ask" });
  const { state: copyState, copy: copyCommand } = useCopyFeedback(UPDATE_COMMAND);
  const copyLabel = t(copyState === "failed" ? "common.copyFailed" : "chat.claudeUpdate.copy");

  const update = () => {
    setPhase({ kind: "updating" });
    api<{ version: string }>(`/api/instances/${encodeURIComponent(instance.instanceId)}/claude-update`, {
      method: "POST",
      body: JSON.stringify({}),
    })
      .then(async ({ version }) => {
        setPhase({ kind: "updated", version });
        await refreshInstances();
      })
      .catch((error: unknown) =>
        setPhase({ kind: "failed", error: friendlyError(error) }),
      );
  };

  const retry = onRetry && (
    <Button size="row" look="quiet" icon={<RefreshCw />}
      onClick={onRetry}
    >
      {t("common.tryAgain")}
    </Button>
  );

  return (
    <div className="mt-2 text-[13px] text-ink" role="group" aria-label={t("chat.claudeUpdate.aria")}>
      {phase.kind === "ask" && (
        <>
          <p className="leading-relaxed">{t("chat.claudeUpdate.offer")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="row" look="primary" icon={<Download />}
              onClick={update}
            >
              {t("chat.claudeUpdate.doIt")}
            </Button>
            <Button size="row" look="quiet"
              onClick={() => setPhase({ kind: "manual" })}
            >
              {t("chat.claudeUpdate.myself")}
            </Button>
          </div>
        </>
      )}
      {phase.kind === "updating" && (
        <p className="flex items-center gap-2 text-ink-secondary" aria-live="polite">
          <Spinner /> {t("chat.claudeUpdate.updating")}
        </p>
      )}
      {phase.kind === "updated" && (
        <>
          <p className="flex items-center gap-1.5 text-success" aria-live="polite">
            <Check size={13} aria-hidden="true" /> {t("engines.claudeUpdated", { version: phase.version })}
          </p>
          {retry && <div className="mt-2">{retry}</div>}
        </>
      )}
      {(phase.kind === "manual" || phase.kind === "failed") && (
        <>
          {phase.kind === "failed" && <Problem at="inline" className="mb-1.5 wrap-anywhere">{phase.error}</Problem>}
          <p className="leading-relaxed text-ink-secondary">{t("chat.claudeUpdate.manual")}</p>
          <div className="mt-1.5 flex items-center gap-1 rounded-md bg-inset/60 px-2 py-1 font-mono text-[12px]">
            <span className="flex-1 select-all">{UPDATE_COMMAND}</span>
            <IconButton square size="tight"
              onClick={copyCommand}
              label={copyLabel}
            >
              {copyState === "copied" ? <Check size={13} className="text-success" /> : copyState === "failed" ? <X size={13} className="text-danger" /> : <Copy size={13} />}
            </IconButton>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {retry}
            {phase.kind === "failed" && (
              <Button size="row" look="quiet"
                onClick={update}
              >
                {t("chat.claudeUpdate.tryAgain")}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
