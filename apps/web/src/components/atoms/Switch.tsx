import { useRef, type ComponentProps, type CSSProperties } from "react";
import { Switch as SwitchPart, SwitchThumb } from "@ui-sdk/react/switch";
import { cn } from "@/lib/cn";
import { SYSTEM_SWITCH_ROOM, useSystemControl } from "@/lib/system-control";
import { useOptimisticSwitch } from "./optimistic-switch";
import { NOT_INTO_A_NEIGHBOUR } from "./touch-area";

export interface SwitchProps extends Omit<ComponentProps<"button">, "children" | "className" | "style" | "role" | "type" | "value" | "defaultValue" | "onChange" | "form"> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void | Promise<unknown>;
  busy?: boolean;
  tint?: { on: string; hover: string };
  className?: string;
}

export function Switch({ checked: saved, onCheckedChange, busy = false, tint, disabled: isOff = false, onKeyDown, className, ...button }: SwitchProps) {
  const { checked, isSaving, change } = useOptimisticSwitch(saved, busy, onCheckedChange);
  const disabled = isOff && !isSaving;
  const room = useRef<HTMLButtonElement>(null);
  const drawnByPhone = useSystemControl(room, { kind: "switch", on: checked, tint: tint?.on ?? "var(--color-accent-border)", disabled, label: button["aria-label"] }, (on) => {
    if (on !== checked) room.current?.click();
  });

  return (
    <SwitchPart
      {...button}
      ref={room}
      checked={checked}
      disabled={disabled}
      aria-busy={isSaving || undefined}
      data-ui-toggle=""
      onCheckedChange={(next, press) => isSaving ? press.cancel() : change(next)}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.key !== "Enter" || event.defaultPrevented) return;
        event.preventDefault();
        if (!event.repeat) event.currentTarget.click();
      }}
      style={{ ...(tint ? { "--switch-on": tint.on, "--switch-on-hover": tint.hover } : {}), ...(drawnByPhone ? SYSTEM_SWITCH_ROOM : {}) } as CSSProperties}
      className={cn(
        "group/switch relative inline-flex h-5 w-8 shrink-0 items-center rounded-full border border-transparent not-forced-colors:outline-none transition-[background-color] duration-base ease-[ease]",
        "touch:before:absolute touch:before:-inset-x-1.5 touch:before:-inset-y-[13px] touch:before:content-[''] off:opacity-50", NOT_INTO_A_NEIGHBOUR,
        "data-unchecked:bg-fill-pressed data-unchecked:ready:hover:bg-ink/18",
        "[--switch-on:var(--color-accent-border)] [--switch-on-hover:var(--color-accent)] data-checked:bg-(--switch-on) data-checked:ready:hover:bg-(--switch-on-hover)",
        className,
      )}
    >
      <SwitchThumb
        className={cn(
          "pointer-events-none absolute start-px top-px size-4 rounded-full border border-transparent bg-white shadow-[0_1px_3px_0_rgb(28_28_28/0.12)]",
          "[transition:translate_240ms_var(--tako-ease-out),scale_160ms_var(--tako-ease-out)] motion-reduce:transition-none",
          "data-unchecked:origin-left data-checked:origin-right data-checked:translate-x-3 rtl:data-unchecked:origin-right rtl:data-checked:origin-left rtl:data-checked:-translate-x-3",
          "group-ready/switch:group-active/switch:scale-x-[1.11] group-ready/switch:group-active/switch:scale-y-[0.9] motion-reduce:scale-100!",
        )}
      />
    </SwitchPart>
  );
}
