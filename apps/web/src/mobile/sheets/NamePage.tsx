import { useContext, useEffect, useRef, useState } from "react";

import { X } from "../../icons";
import { BareField } from "@/components/atoms/BareField";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { haptic } from "../haptics";
import { Sheet } from "../Sheet";
import { PushSettledContext } from "../sheet/push-settled";
import { Problem } from "@/components/molecules/Problem";
import { Card } from "@/components/molecules/RowGroup";
import { rowCls } from "@/components/molecules/Row";

interface NamePageProps {
  open?: boolean;
  title: string;
  label: string;
  placeholder: string;
  value?: string;
  maxLength: number;
  action: string;
  errorMessage?: string;
  onSave: (name: string) => Promise<"saved" | "failed">;
  onCancel: () => void;
}

export function NamePage({ open = true, ...page }: NamePageProps) {
  const [working, setWorking] = useState(false);
  return (
    <Sheet open={open} onClose={working ? () => {} : page.onCancel} title={page.title} layerClassName="z-[80]">
      <NameForm {...page} working={working} setWorking={setWorking} />
    </Sheet>
  );
}

function NameForm({ label, placeholder, value = "", maxLength, action, errorMessage, onSave, onCancel, working, setWorking }: Omit<NamePageProps, "open" | "title"> & { working: boolean; setWorking: (working: boolean) => void }) {
  const [name, setName] = useState(value);
  const [failed, setFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const settled = useContext(PushSettledContext);
  const trimmed = name.trim();
  useEffect(() => {
    if (!settled) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [settled]);
  const cancel = () => {
    inputRef.current?.blur();
    onCancel();
  };
  const save = async () => {
    if (working || !trimmed) return;
    if (trimmed === value) { cancel(); return; }
    setWorking(true);
    setFailed(false);
    haptic("tap");
    const outcome = await onSave(trimmed).catch(() => "failed" as const);
    setWorking(false);
    if (outcome === "failed") { haptic("error"); setFailed(true); return; }
    inputRef.current?.blur();
    haptic("success");
  };
  return (
    <form className="px-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <Card label={label}>
        <div className={cn(rowCls, "gap-2 py-2")}>
          <BareField
            ref={inputRef}
            data-name-input=""
            aria-label={label}
            autoComplete="off"
            enterKeyHint="done"
            maxLength={maxLength}
            disabled={working}
            value={name}
            placeholder={placeholder}
            onValueChange={(next) => { setName(next); setFailed(false); }}
            className="min-h-9 min-w-0 flex-1 border-0 bg-transparent text-title font-medium text-ink outline-none placeholder:text-ink-tertiary"
          />
          {name.length > 0 && !working && (
            <IconButton size="row" label={t("mobile.settings.clearName")}
              onClick={() => { setName(""); setFailed(false); inputRef.current?.focus(); }}
            >
              <X size={14} aria-hidden />
            </IconButton>
          )}
        </div>
      </Card>
      <div className="pt-4" aria-busy={working}>
        {failed && <Problem className="mb-3">{errorMessage}</Problem>}
        <div className="flex gap-2">
          <Button disabled={working} onClick={cancel} className="flex-1">{t("mobile.settings.cancel")}</Button>
          <Button look="primary" busy={working} type="submit" data-name-save="" disabled={!trimmed} className="flex-1">
            {action}
          </Button>
        </div>
      </div>
    </form>
  );
}
