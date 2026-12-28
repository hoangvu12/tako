import { useRef } from "react";

import { t } from "@/lib/i18n";
import { Icon } from "@/components/atoms/icons/Icon";
import { IconButton } from "@/components/atoms/IconButton";
import { TextField, type TextFieldProps } from "@/components/atoms/TextField";

type SearchFieldProps = Omit<TextFieldProps, "value" | "onValueChange" | "type" | "aria-label" | "start" | "end" | "ref"> & {
  value: string;
  onChange: (value: string) => void;
  label: string;
};

export function SearchField({ value, onChange, label, onKeyDown, ...input }: SearchFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange("");
    field.current?.focus();
  };
  return (
    <TextField
      autoComplete="off"
      spellCheck={false}
      placeholder={label}
      {...input}
      ref={field}
      type="search"
      value={value}
      onValueChange={onChange}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || event.key !== "Escape" || !value) return;
        event.preventDefault();
        event.stopPropagation();
        clear();
      }}
      aria-label={label}
      start={<Icon name="search" size={14} className="shrink-0" />}
      end={value && <IconButton square size="tight" label={t("model.simple.clearSearch")} onClick={clear} className="-me-1.5"><Icon name="close" size={14} /></IconButton>}
    />
  );
}
