import { useId, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ChevronRight } from "@/icons";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { Pressable } from "@/components/atoms/Pressable";
import { KeptChoices } from "@/components/organisms/settings/KeptRows";
import { rowCls, rowEndCls, RowMark, RowText } from "./ListRows";
import { useSpot } from "@/components/organisms/settings/settings-spot";

export const SIMPLE_CARD = "flex flex-col rounded-[12px] border-[0.5px] border-transparent bg-composer p-1 drawer:rounded-[16px] drawer:bg-menu";
export const SIMPLE_BUTTONS = cn(
  "[&_.ui-button]:h-8 [&_.ui-button]:gap-1 [&_.ui-button]:rounded-full [&_.ui-button]:border-0 [&_.ui-button]:px-3 [&_.ui-button]:py-1.5 [&_.ui-button]:text-[13px] [&_.ui-button]:leading-[18px] [&_.ui-button]:tracking-[0.015em] [&_.ui-button]:font-normal [&_.ui-button]:whitespace-nowrap [&_.ui-button]:transition-[background-color,color] [&_.ui-button]:duration-[120ms] [&_.ui-button]:ease-[ease-out]",
  "[&_.ui-button:not(.ui-button-primary,.ui-button-danger)]:bg-ink/[0.06] [&_.ui-button:not(.ui-button-primary,.ui-button-danger)]:text-ink [&_.ui-button:not(.ui-button-primary,.ui-button-danger)]:shadow-none [&_.ui-button:not(.ui-button-primary,.ui-button-danger):enabled:hover]:bg-ink/10",
  "[&_.ui-button:not(.ui-button-primary,.ui-button-danger):disabled]:bg-ink/[0.04] [&_.ui-button:not(.ui-button-primary,.ui-button-danger):disabled]:text-ink/30 [&_.ui-button:disabled]:opacity-100 [&_.ui-button:disabled]:cursor-default",
  "[&_.ui-button-primary]:bg-ink [&_.ui-button-primary]:text-app [&_.ui-button-primary:enabled:hover]:bg-ink/85",
  "[&_.ui-button-danger]:bg-[#e72e3b] [&_.ui-button-danger]:text-white [&_.ui-button-danger:enabled:hover]:bg-[#c82532]",
);

export function SettingsLook({ children }: { children: ReactNode }) {
  return <div className="settings-look"><div className="settings-pane">{children}</div></div>;
}

export function Card({ subtitle }: { subtitle: string }) {
  return (
    <div data-card="" className="flex flex-col gap-2.5">
      <div className="rounded-[12px] border-[0.5px] border-transparent bg-composer px-3 py-2.5">
        <div className="text-[13px] leading-[18px] tracking-[-0.08px] text-ink-secondary">{subtitle}</div>
      </div>
    </div>
  );
}

export function SettingRow({ title, subtitle, icon, narrowIcon = false, children, message }: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: IconName | React.ReactElement;
  narrowIcon?: boolean;
  children: React.ReactNode;
  message?: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <>
      <div role="group" aria-labelledby={titleId} data-setting-row="" className={cn(rowCls, "flex-wrap", narrowIcon && "gap-x-2")}>
        {icon && <RowMark narrow={narrowIcon}>{typeof icon === "string" ? <Icon name={icon} size={15} className="text-ink-secondary" /> : icon}</RowMark>}
        <RowText title={title} hint={subtitle} titleId={titleId} />
        <div className={cn(rowEndCls, "sm:max-w-[60%]")}>{children}</div>
        {message && <div className="basis-full text-[12px]">{message}</div>}
      </div>
      <KeptChoices title={title} underMark={icon !== undefined} />
    </>
  );
}

export function SettingsFold({ title, hint, open, onToggle, children }: { title: string; hint: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId();
  const spot = useSpot(title);
  return (
    <section className="flex flex-col">
      <Pressable look="row" aria-expanded={open} aria-controls={id} onClick={onToggle} data-settings-fold=""
        className="group flex items-center gap-3 rounded-xl px-3.5 py-2 max-sm:px-4">
        <span className="min-w-0 flex-1">
          <span {...spot} data-row-title="" className="block text-ink">{title}</span>
          <span data-row-hint="" className="block text-ink-secondary">{hint}</span>
        </span>
        <ChevronRight size={14} aria-hidden="true" className="-me-0.5 shrink-0 text-ink-tertiary transition-[rotate] duration-240 ease-(--tako-ease-out) group-aria-expanded:rotate-90 motion-reduce:transition-none rtl:-scale-x-100" />
      </Pressable>
      <div className="settings-fold" data-open={open ? "" : undefined} inert={!open}>
        <div id={id} className="flex flex-col gap-6 pt-1.5">{children}</div>
      </div>
    </section>
  );
}

export function SettingsGroup({ label, hint, block, actions, footnote, children }: {
  label?: string;
  hint?: ReactNode;
  block?: string;
  actions?: ReactNode;
  footnote?: ReactNode;
  children: ReactNode;
}) {
  const labelId = useId();
  const spot = useSpot(label);
  return (
    <section
      data-settings-block={block}
      aria-labelledby={label ? labelId : undefined}
      className="flex scroll-mt-4 flex-col gap-2.5 has-[>[data-settings-rows]:empty]:hidden has-[>[data-settings-rows]>:only-child:empty]:hidden"
    >
      {(label || actions) && (
        <div data-settings-group-head="" className="flex min-h-[18px] items-center gap-3 px-3">
          <div className="min-w-0 flex-1">
            <div className="flex w-full items-center justify-between gap-x-3 gap-y-1 max-sm:flex-wrap">
              {label && <h3 id={labelId} {...spot} data-settings-heading="" className="text-[13px] leading-[18px] font-normal tracking-[0.015em] text-ink-secondary">{label}</h3>}
              {actions}
            </div>
            {hint && <p data-settings-group-hint="" className="text-[13px] leading-[18px] text-ink-secondary">{hint}</p>}
          </div>
        </div>
      )}
      {children}
      {footnote && <p data-settings-footnote="" className="-mt-0.5 px-3 text-[12px] leading-4 tracking-[0.015em] text-ink-tertiary empty:hidden">{footnote}</p>}
    </section>
  );
}

export function PageIntro({ children }: { children: ReactNode }) {
  return <p className="m-0 px-3.5 max-sm:px-4 text-pretty text-[13px] leading-[18px] text-ink-secondary">{children}</p>;
}

export function SettingsRows({ children }: { children: ReactNode }) {
  return <div data-settings-rows="" className={cn(SIMPLE_CARD, "flex flex-col empty:hidden")}>{children}</div>;
}
