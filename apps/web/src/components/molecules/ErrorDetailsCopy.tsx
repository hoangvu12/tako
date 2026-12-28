import { useEffect, useState } from "react";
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
  return (
    <TextButton data-error-details-copy="" className="-ms-1.5" onClick={() => void copyText(details).then((result) => setState(result === "copied" ? "copied" : "failed"))}>
      <span aria-live="polite">{state === "copied" ? t("chat.error.detailsCopied") : state === "failed" ? t("common.copyFailed") : t("chat.error.copyDetails")}</span>
    </TextButton>
  );
}
