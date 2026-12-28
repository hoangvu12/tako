import { useState } from "react";
import { TextButton } from "@/components/atoms/TextButton";
import { FolderOpen } from "@/icons";
import { t } from "@/lib/i18n";
import { Problem } from "@/components/molecules/Problem";

const REVEALABLE_PATH = /^(?:\/(?!\/)|[a-zA-Z]:[\\/])/;

function revealBridge(): NonNullable<Window["takoDesktop"]>["revealInFolder"] {
  return typeof window === "undefined" ? undefined : window.takoDesktop?.revealInFolder;
}

export function OutsideWorkspaceFile({ filePath }: { filePath: string }) {
  const [problem, setProblem] = useState("");
  const reveal = revealBridge();
  if (!reveal || !REVEALABLE_PATH.test(filePath)) {
    return (
      <code title={t("attach.outsideWorkspacePath")} className="select-all break-all text-ink">
        {filePath}
      </code>
    );
  }
  const show = async () => {
    setProblem("");
    try {
      const result = await reveal(filePath);
      if (result === "missing") setProblem(t("attach.revealMissing"));
      else if (result !== "shown") setProblem(t("attach.revealFailed"));
    } catch {
      setProblem(t("attach.revealFailed"));
    }
  };
  return (
    <>
      <TextButton look="accent" size="small" onClick={() => void show()} title={filePath}>
        <span className="inline-flex items-center gap-1"><FolderOpen size={12} className="shrink-0" aria-hidden="true" />{t("attach.showInFolder")}</span>
      </TextButton>
      <Problem at="sentence">{problem}</Problem>
    </>
  );
}
