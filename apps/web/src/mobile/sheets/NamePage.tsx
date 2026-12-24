import { useEffect, useId, useRef, useState } from "react";

import { X } from "../../icons";
import { WorkingDots } from "@/components/WorkingIndicator";
import { t } from "@/lib/i18n";
import { haptic } from "../haptics";
import { Sheet } from "../Sheet";
import { useSheetPushSettled } from "../SheetPush";
import { SettingsSection } from "./SettingsRow";

interface NamePageProps {
  open?: boolean;
  title: string;
  label: string;
  placeholder: string;
  value?: string;
  maxLength: number;
  action: string;
  errorMessage?: string;
  /** Return false to stay and show `errorMessage`. */
  onSave: (name: string) => Promise<boolean> | void;
  onCancel: () => void;
}

/** One name to type, as a page of the Settings stack or a sheet of its own. */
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
  const nameId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const settled = useSheetPushSettled();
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
    const saved = await Promise.resolve(onSave(trimmed)).catch(() => false);
    setWorking(false);
    if (saved === false) { haptic("error"); setFailed(true); return; }
    inputRef.current?.blur();
    haptic("success");
  };
  return (
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <SettingsSection card title={label}>
        <div className="flex min-h-[52px] items-center gap-2 px-4 py-2">
          <input
            ref={inputRef}
            id={nameId}
            type="text"
            data-name-input=""
            aria-label={label}
            autoComplete="off"
            enterKeyHint="done"
            maxLength={maxLength}
            disabled={working}
            value={name}
            placeholder={placeholder}
            onChange={(event) => { setName(event.target.value); setFailed(false); }}
            className="min-h-9 min-w-0 flex-1 border-0 bg-transparent text-[17px] font-medium text-ink outline-none placeholder:text-ink-tertiary"
          />
          {name.length > 0 && !working && (
            <button
              type="button"
              data-no-press=""
              aria-label={t("mobile.settings.clearName")}
              onClick={() => { setName(""); setFailed(false); inputRef.current?.focus(); }}
              className="mobile-press flex size-7 shrink-0 items-center justify-center rounded-full bg-ink/[0.08] text-ink-secondary"
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
      </SettingsSection>
      <div className="px-4 pt-4" aria-busy={working}>
        {failed && errorMessage && <p role="alert" className="mb-3 px-1 text-[14px] leading-5 text-danger">{errorMessage}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={working} onClick={cancel} className="mobile-press flex min-h-11 flex-1 items-center justify-center rounded-full bg-ink/[0.06] px-4 text-[15px] font-semibold text-ink">{t("mobile.settings.cancel")}</button>
          <button type="submit" data-name-save="" disabled={working || !trimmed} className="mobile-press flex min-h-11 flex-1 items-center justify-center rounded-full bg-ink px-4 text-[15px] font-semibold text-app disabled:opacity-40">
            {working ? <WorkingDots size={4} /> : action}
          </button>
        </div>
      </div>
    </form>
  );
}
