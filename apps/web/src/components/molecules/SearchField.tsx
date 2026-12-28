import { useRef, type InputHTMLAttributes } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Icon } from "@/components/atoms/icons/Icon";
import { RowIconButton } from "./GrokDialog";

type SearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "aria-label"> & {
  value: string;
  onChange: (value: string) => void;
  label: string;
};

export function SearchField({ value, onChange, label, placeholder = label, className, onKeyDown, ...input }: SearchFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange("");
    field.current?.focus();
  };
  return (
    <label className={cn("flex h-8 min-w-0 shrink-0 cursor-text items-center gap-2 rounded-[10px] border border-transparent bg-ink/[0.08] ps-[9px] pe-px text-ink-secondary max-sm:h-10 max-sm:pe-[5px]", className)}>
      <Icon name="search" size={14} className="shrink-0" />
      <input
        autoComplete="off"
        spellCheck={false}
        {...input}
        ref={field}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented || event.key !== "Escape" || !value) return;
          event.preventDefault();
          event.stopPropagation();
          clear();
        }}
        aria-label={label}
        placeholder={placeholder}
        className="h-full w-full min-w-0 appearance-none border-0! bg-transparent p-0 text-[13px] leading-[18px] text-ink outline-none placeholder:text-ink/40 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && <RowIconButton icon="close" label={t("model.simple.clearSearch")} onClick={clear} />}
    </label>
  );
}
