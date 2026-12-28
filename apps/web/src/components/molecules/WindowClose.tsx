import { t } from "@/lib/i18n";
import { Icon } from "@/components/atoms/icons/Icon";
import { IconButton } from "@/components/atoms/IconButton";

export function WindowClose({ label = t("common.close"), className, ...button }: { label?: string; look?: "quiet" | "floating"; disabled?: boolean; onClick: () => void; className?: string; "data-tour"?: string; "data-autofocus"?: "" }) {
  return (
    <IconButton {...button} size="corner" label={label} className={className}>
      <Icon name="close" size={16} />
    </IconButton>
  );
}
