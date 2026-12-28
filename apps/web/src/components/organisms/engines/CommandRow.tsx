import { useState } from "react";
import { Check, TerminalSquare } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { CopyButton } from "@/components/molecules/CopyButton";
import { t } from "@/lib/i18n";
import { serverTerminal } from "./engine-setup-facts";

const OPENED_SHOWN_MS = 2_200;

export function CommandRow({ command, actionLabel, compact = false }: { command: string; actionLabel: string; compact?: boolean }) {
  const [opened, setOpened] = useState(false);
  const [noTerminal, setNoTerminal] = useState(false);
  const canOpen = serverTerminal() && !noTerminal;
  const terminalIcon = opened ? <Check /> : <TerminalSquare />;

  const openTerminal = async () => {
    if (!await window.takoDesktop!.openInstallTerminal!(command)) return setNoTerminal(true);
    setOpened(true);
    window.setTimeout(() => setOpened(false), OPENED_SHOWN_MS);
  };
  const noTerminalNote = noTerminal && <p role="status" className="mt-1.5 text-note leading-relaxed text-ink-secondary">{t("engineSetup.noTerminal")}</p>;
  const quietCopy = <CopyButton size="row" look="quiet" text={command} aria-label={t("engineSetup.copyCommand")}>{t("engineSetup.copy")}</CopyButton>;

  if (compact) {
    return (
      <>
        <div className="mt-2 flex min-w-0 items-center gap-1.5 rounded-lg border border-transparent bg-app px-2 py-1.5">
          <code className="min-w-0 flex-1 truncate font-mono text-note text-ink-secondary" title={command}>{command}</code>
          {quietCopy}
          {canOpen && (
            <Button size="row" look="primary" icon={terminalIcon} onClick={() => void openTerminal()} aria-label={actionLabel} title={actionLabel}>
              {t(opened ? "engineSetup.opened" : "engineSetup.terminal")}
            </Button>
          )}
          <span aria-live="polite" className="sr-only">{opened ? t("engineSetup.openedHint") : ""}</span>
        </div>
        {noTerminalNote}
      </>
    );
  }

  return (
    <div className="mt-3">
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-transparent bg-app px-2.5 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-small text-ink-secondary" title={command}>{command}</code>
        {canOpen && quietCopy}
      </div>
      {canOpen ? (
        <>
          <Button look="primary" icon={terminalIcon} onClick={() => void openTerminal()} className="mt-2 w-full">
            {opened ? t("engineSetup.terminalOpened") : actionLabel}
          </Button>
          <p aria-live="polite" className="mt-1.5 text-center text-note text-ink-tertiary">{t(opened ? "engineSetup.pasteHint" : "engineSetup.copyOnOpenHint")}</p>
        </>
      ) : <CopyButton text={command} copied={t("engineSetup.commandCopied")} className="mt-2 w-full">{t("engineSetup.copyCommand")}</CopyButton>}
      {noTerminalNote}
    </div>
  );
}
