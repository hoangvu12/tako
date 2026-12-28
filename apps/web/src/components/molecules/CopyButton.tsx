import { Check, Copy, X } from "@/icons";
import { Button, type ButtonProps } from "@/components/atoms/Button";
import { IconButton, type IconButtonProps } from "@/components/atoms/IconButton";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export function CopyButton({ text, children, copied = t("engineSetup.copied"), ...button }: Omit<ButtonProps, "icon" | "onClick" | "children" | "busyLabel"> & { text: string; children: string; copied?: string }) {
  const { state, copy } = useCopyFeedback(text);
  const words = { idle: children, copied, failed: t("common.notCopied") };
  return (
    <Button {...button} icon={state === "copied" ? <Check /> : state === "failed" ? <X /> : <Copy />} onClick={copy}>
      <SteadyLabel words={Object.values(words)}>{words[state]}</SteadyLabel>
    </Button>
  );
}

export function CopyIconButton({ text, label, size }: { text: string; label: string } & Pick<IconButtonProps, "size">) {
  const { state, copy } = useCopyFeedback(text);
  return (
    <IconButton size={size} label={state === "failed" ? t("common.copyFailed") : label} onClick={copy}>
      {state === "copied" ? <Check size={14} className="text-success" /> : state === "failed" ? <X size={14} className="text-danger" /> : <Copy size={14} />}
    </IconButton>
  );
}
