import { useEffect, useState } from "react";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { TextButton } from "@/components/atoms/TextButton";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export function ErrorDetailsCopy({ details }: { details: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 1600);
    return () => clearTimeout(timer);
  }, [state]);
  const words = { idle: t("chat.error.copyDetails"), copied: t("chat.error.detailsCopied"), failed: t("common.notCopied") };
  return (
    <TextButton data-error-details-copy="" className="-ms-1.5" onClick={() => void copyText(details).then((result) => setState(result === "copied" ? "copied" : "failed"))}>
      <SteadyLabel words={Object.values(words)} align="start"><span aria-live="polite">{words[state]}</span></SteadyLabel>
    </TextButton>
  );
}
