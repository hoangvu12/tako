import { useId, useState, type ReactNode } from "react";

import { VOICE_SERVICE_IDS, type KeyVerdict, type VoiceServiceId } from "../../../../../../packages/shared/voice-services";
import { ExternalLink, KeyRound } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { usePhoneLayout } from "@/lib/use-media-query";
import { useStore } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";
import { Button, type ButtonSize } from "@/components/atoms/Button";
import { BareField } from "@/components/atoms/BareField";
import { checkServiceKey, keyUrl, saveServiceKey, serviceName, type KeyedServiceId } from "@/components/organisms/voice/choose/services";

const holdsCalls = (id: KeyedServiceId): id is VoiceServiceId => (VOICE_SERVICE_IDS as readonly string[]).includes(id);

type Refusal = Exclude<KeyVerdict, { ok: true }>["reason"];
const REFUSALS = {
  refused: "voice.key.refused",
  unreachable: "voice.key.unreachable",
  allowance: "voice.settings.key.allowance",
  "no-access": "voice.settings.key.noAccess",
  unexpected: "voice.settings.key.unexpected",
} as const satisfies Record<Refusal, string>;

export interface KeyEntry {
  draft: string;
  type(draft: string): void;
  checking: boolean;
  problem: string | null;
  refusedByService: boolean;
  submit(): void;
}

export function useKeyEntry(id: KeyedServiceId, { onSaved, onItsWay }: { onSaved?(): void; onItsWay?(isOnItsWay: boolean): void } = {}): KeyEntry {
  const { dispatch } = useStore();
  const [draft, setDraft] = useState("");
  const [checking, setChecking] = useState(false);
  const [trouble, setTrouble] = useState<{ text: string; refusedByService: boolean } | null>(null);
  const submit = async () => {
    const key = draft.trim();
    if (!key || checking) return;
    const refuse = (why: { text: string; refusedByService: boolean }) => { setTrouble(why); onItsWay?.(false); };
    setChecking(true);
    setTrouble(null);
    onItsWay?.(true);
    try {
      const verdict = holdsCalls(id) ? await checkServiceKey(id, key) : null;
      if (verdict && !verdict.ok) return refuse({ text: t(REFUSALS[verdict.reason], { service: serviceName(id) }), refusedByService: verdict.reason === "refused" });
      dispatch({ type: "configStatus", config: await saveServiceKey(id, key) });
      setDraft("");
      onSaved?.();
    } catch (cause) {
      refuse({ text: friendlyError(cause), refusedByService: false });
    } finally {
      setChecking(false);
    }
  };
  return {
    draft, checking, problem: trouble?.text ?? null, refusedByService: trouble?.refusedByService ?? false,
    type: (next) => { setDraft(next); setTrouble(null); },
    submit: () => void submit(),
  };
}

const hidden = (lastFour = ""): string => `${"•".repeat(19)}${lastFour}`;
const HIDDEN_KEY = "font-mono text-label tracking-[0.12em] text-ink";

const FIELD = "flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-field px-3 text-ink-secondary touch:h-11";

export function KeyForm({ id, entry, action, busyAction, autoFocus, buttonSize = "card", buttonClassName, className, fieldClassName, inTheField, children }: {
  id: KeyedServiceId;
  entry: KeyEntry;
  action: string;
  busyAction: string;
  autoFocus?: boolean;
  buttonSize?: ButtonSize;
  buttonClassName?: string;
  className?: string;
  fieldClassName?: string;
  inTheField?: ReactNode;
  children?: ReactNode;
}) {
  const field = useId();
  const isTight = usePhoneLayout();
  const label = id === "own-server" ? t("voice.settings.key") : t("voice.key.paste", { service: serviceName(id) });
  return (
    <form data-voice-key={id} className={cn("flex min-h-9 w-full min-w-0 items-center gap-2", className)} onSubmit={(event) => { event.preventDefault(); if (entry.draft.trim()) entry.submit(); else document.getElementById(field)?.focus(); }}>
      <label htmlFor={field} className={cn(FIELD, fieldClassName, entry.refusedByService ? "bg-danger-wash" : "bg-field")}>
        <KeyRound size={14} aria-hidden="true" className="shrink-0" />
        <span className="relative flex h-full min-w-0 flex-1">
          <BareField
            id={field}
            type="password"
            dir="ltr"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus={autoFocus}
            value={entry.draft}
            disabled={entry.checking}
            placeholder={isTight ? t("settings.voice.keyPlaceholder") : label}
            aria-label={label}
            aria-invalid={entry.refusedByService || undefined}
            onValueChange={entry.type}
            className={cn("h-full flex-1 text-body", entry.refusedByService && "text-transparent caret-ink")}
          />
          {entry.refusedByService && (
            <span aria-hidden="true" data-voice-key-refused="" dir="ltr" className={cn("pointer-events-none absolute top-1/2 left-0 max-w-full -translate-y-1/2 truncate", HIDDEN_KEY)}>
              {hidden(entry.draft.trim().slice(-4))}
            </span>
          )}
        </span>
        {inTheField}
      </label>
      <Button look="primary" size={buttonSize} busy={entry.checking} busyLabel={busyAction} type="submit" data-voice-key-save="" className={buttonClassName}>
        {action}
      </Button>
      {children}
    </form>
  );
}

export function SavedKey({ last4, className }: { last4?: string; className?: string }) {
  return (
    <span data-voice-key-saved="" className={cn("flex min-w-0 items-center gap-2.5 text-ink-secondary", className)}>
      <KeyRound size={14} aria-hidden="true" className="shrink-0" />
      <span aria-label={last4 ? t("voice.settings.key.ending", { last4 }) : t("voice.key.added")} className={cn("flex min-w-0", HIDDEN_KEY)}>
        <span className="h-[1lh] min-w-0 overflow-hidden wrap-anywhere">{hidden()}</span>
        {last4 && <span data-voice-key-last4="" className="shrink-0">{last4}</span>}
      </span>
    </span>
  );
}

export function GetKeyLink({ id, className, namesTheService = true }: { id: KeyedServiceId; className?: string; namesTheService?: boolean }) {
  const url = keyUrl(id);
  if (!url) return null;
  return (
    <TextButton look="accent" onClick={() => void openExternalLink(url)} className={className}>
      <span className="inline-flex items-center gap-1.5">
        {namesTheService ? t("voice.settings.key.getFrom", { service: serviceName(id) }) : t("settings.voice.getKey")}
        <ExternalLink size={12} aria-hidden="true" />
      </span>
    </TextButton>
  );
}
