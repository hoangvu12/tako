import { X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { IconButton } from "@/components/atoms/IconButton";

export function ClearField({ label = "", onClear, className }: { label?: string; onClear: () => void; className: string }) {
  return <IconButton label={t("widget.clear", { label })} size="row" onClick={onClear} className={cn("absolute", className)}><X size={14} /></IconButton>;
}
