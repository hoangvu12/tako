import { useId, type ReactNode } from "react";
import { ChevronRight } from "../../icons";
import { cn } from "@/lib/cn";
import { Switch } from "@/components/atoms/Switch";
import { Pressable } from "@/components/atoms/Pressable";

export function SettingsSection({ title, subtitle, hint, card = false, children }: { title?: string; subtitle?: string; hint?: ReactNode; card?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className={cn(card ? "mt-7 px-4" : "mt-6 px-2", "first:mt-0")}>
      {title && <h2 id={id} className="px-4 pb-2 text-[14px] font-semibold leading-5 text-ink-secondary">{title}</h2>}
      {subtitle && <p className="-mt-1 px-4 pb-2.5 text-[14px] leading-5 text-ink-secondary">{subtitle}</p>}
      <div data-settings-card="" className="flex flex-col gap-[2px] overflow-hidden rounded-[16px] [&_:is(.mobile-row,[data-settings-row])]:rounded-none">{children}</div>
      {hint && <p className="px-4 pt-2.5 text-[14px] leading-5 text-ink-secondary">{hint}</p>}
    </section>
  );
}

interface SettingsRowParts {
  icon?: ReactNode;
  label: string;
  detail?: string;
  value?: ReactNode;
}

const ROW = "flex min-h-[52px] w-full items-center gap-4 rounded-2xl px-4 py-3 text-left text-ink";
export const PRESSABLE_SETTINGS_ROW = cn(ROW, "mobile-row");

export function SettingsRowFace({ icon, label, detail, value, chevron, expanded }: SettingsRowParts & { chevron: boolean; expanded?: boolean }) {
  return (
    <>
      {icon && <span aria-hidden className="flex size-6 shrink-0 items-center justify-center text-ink-secondary [&>svg]:size-5">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block wrap-break-word text-[16px] font-medium leading-[22px]">{label}</span>
        {detail && <span className="block text-[14px] leading-5 text-ink-secondary">{detail}</span>}
      </span>
      {value != null && <span className="max-w-[45%] shrink-0 truncate text-[15px] text-ink-secondary">{value}</span>}
      {chevron && <ChevronRight aria-hidden size={18} className={cn("shrink-0 text-ink-tertiary transition-[rotate] duration-240 ease-(--tako-ease-out) motion-reduce:transition-none", value != null && "-ms-2.5", expanded && "rotate-90")} />}
    </>
  );
}

export function SettingsRow({ onClick, chevron = Boolean(onClick), expanded, ...parts }: SettingsRowParts & {
  onClick?: () => void;
  chevron?: boolean;
  expanded?: boolean;
}) {
  const face = <SettingsRowFace {...parts} chevron={chevron} expanded={expanded} />;
  if (onClick) return <Pressable aria-expanded={expanded} onClick={onClick} data-settings-row="" className={PRESSABLE_SETTINGS_ROW}>{face}</Pressable>;
  return <div data-settings-row="" className={ROW}>{face}</div>;
}

export function SettingsSwitch({ icon, label, detail, checked, onChange, ...rest }: { icon?: ReactNode; label: string; detail?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; "data-advanced-switch"?: string }) {
  const id = useId();
  return (
    <label className="mobile-row flex min-h-[52px] w-full cursor-pointer items-center gap-4 rounded-2xl px-4 py-3 text-left text-ink">
      {icon && <span aria-hidden className="flex size-6 shrink-0 items-center justify-center text-ink-secondary [&>svg]:size-5">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span id={id} className="block text-[16px] font-medium leading-[22px]">{label}</span>
        {detail && <span id={`${id}-detail`} className="block text-[14px] leading-5 text-ink-secondary">{detail}</span>}
      </span>
      <Switch {...rest} checked={checked} onCheckedChange={onChange} aria-labelledby={id} aria-describedby={detail ? `${id}-detail` : undefined} />
    </label>
  );
}
