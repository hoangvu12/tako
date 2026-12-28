import { IconButton } from "@/components/atoms/IconButton";
import { Trash2 } from "@/icons";

export function RemoveButton({ label, disabled, onClick, className }: { label: string; disabled?: boolean; onClick: () => void; className?: string }) {
  return <IconButton size="tight" label={label} disabled={disabled} onClick={onClick} className={className}><Trash2 size={14} className="touch:size-4.5" /></IconButton>;
}
