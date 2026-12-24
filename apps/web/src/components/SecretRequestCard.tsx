import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ExternalLink, Loader2, LockKeyhole, RefreshCw } from "../icons";

import { CUSTOM_SECRET_TARGET, credentialConfigPatch, credentialResumeOutcome, desktopCredentialSlot, isConfigCredentialTarget, isCredentialTargetId } from "../../../../packages/shared/credential-request";
import { cn } from "@/lib/cn";
import { connectOnePassword } from "@/lib/logins";
import { useBotDeviceConfigSaver } from "@/lib/config-saver";
import { useDeviceApi } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { api, ApiError, useStore, type Bot, type Message } from "@/state/store";
import { friendlyError, plainErrorLine } from "@/lib/plain-error";
import { ASK_QUIET_BUTTON, AskCard, CARD_FIELD, CardSettledRow, cardPrimary, returnFocusToComposer } from "./AskCard";
import { EmailServerInputs } from "./EmailCard";
import type { EmailServerFields } from "../../../../packages/shared/email";
import { productName } from "@/lib/brand";
import { sealCardSecret, SealTrustError } from "@/lib/card-seal";
import type { CardSealKey } from "../../../../packages/shared/saved-secrets";
import { Icon } from "./Icon";
import { Toggle } from "./ui/Toggle";
import { useSettleFold } from "./settle-fold";
import { takeOfferedSecret, watchOfferedSecrets } from "@/lib/composer-secret";

// Security: the value goes straight to the host's settings, never into the chat. A custom secret leaves this app only
// sealed for the server that keeps it, so a relay between them (the VPS tunnel, a Cloud's proxy) never reads it.

/** What a failed send says: the server's own plain words, never a stack, a module address or a crypto error. */
export function secretErrorLine(error: unknown): string {
  if (error instanceof SealTrustError) return t("seal.untrusted");
  if (error instanceof ApiError) return friendlyError(error, t("secretCard.sendFailed"));
  return t("secretCard.sendFailed");
}

/** Grok's settled secret card: one row, the key in its tile, "Secrets", then one grey line with what happened. */
export function SecretSettledRow({ label, status, tone = "done", title, action, detail }: {
  label: string;
  status: string;
  tone?: "done" | "off" | "failed";
  title?: string;
  action?: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <CardSettledRow ariaLabel={label} icon={<Icon name="key" size={12} />} label={t("secretCard.title")} summary={status}
      tone={tone === "off" ? "closed" : tone} title={title || detail ? label : undefined} detail={title || detail ? <>{title}{detail}</> : undefined} action={action} />
  );
}

/** Takes a value the composer moved here instead of sending it, and puts the caret in the card's field. */
function TakesOfferedSecret({ cardId, onTake }: { cardId: string; onTake: (value: string) => void }) {
  useEffect(() => {
    const take = () => {
      const offered = takeOfferedSecret(cardId);
      if (offered === undefined) return;
      onTake(offered);
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`input[data-secret-card-field="${CSS.escape(cardId)}"]`)?.focus());
    };
    take();
    return watchOfferedSecrets(take);
  }, [cardId, onTake]);
  return null;
}

type SecretRequestCardProps = {
  botId: string;
  color?: Bot["color"];
  threadId: string;
  message: Message;
};

export function SecretRequestCard(props: SecretRequestCardProps) {
  const secret = props.message.secret!;
  const settled = credentialResumeOutcome(secret) !== null || secret.superseded === true || secret.stopped === true;
  const fold = useSettleFold<HTMLDivElement>(settled);
  return <div ref={fold} className="w-full max-w-[560px]"><SecretRequestCardBody {...props} /></div>;
}

function SecretRequestCardBody({
  botId,
  threadId,
  message,
}: SecretRequestCardProps) {
  const { saveKey } = useBotDeviceConfigSaver(useStore().dispatch);
  const request = useDeviceApi();
  const answerFailed = useAnswerFailed();
  const secret = message.secret!;
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const email = secret.delivery === "email";
  // a website login: fill_login types it into the site, so the bot never receives it
  const login = secret.delivery === "login";
  const backup = secret.delivery === "backup";
  const [again, setAgain] = useState("");
  const [username, setUsername] = useState("");
  const [totp, setTotp] = useState("");
  const [address, setAddress] = useState(secret.address ?? "");
  const [server, setServer] = useState<EmailServerFields>({});
  const [needsServer, setNeedsServer] = useState(false);
  // Grok's default: a custom secret is saved to the Vault so the bot can use it again; off, it is used once and forgotten.
  const [remember, setRemember] = useState(true);
  const endpoint = `/api/bots/${encodeURIComponent(botId)}/secret-cards/${encodeURIComponent(message.id)}`;
  const error = localError ?? (secret.error ? plainErrorLine(secret.error) ?? friendlyError(secret.error) : undefined);
  const custom = secret.target === CUSTOM_SECRET_TARGET;
  // A page reached through a desktop paired to another computer: a key that computer keeps in its own encrypted store can
  // only be typed there. Anything its server keeps, a custom secret or a provider key, is typed here like on any page.
  const onlyOnHost = window.duskDesktop?.remoteClient?.active === true && secret.target !== CUSTOM_SECRET_TARGET && desktopCredentialSlot(secret.target) !== null;
  const outcome = credentialResumeOutcome(secret);
  const provided = outcome === "provided";
  const declined = outcome === "dismissed";
  const superseded = secret.superseded === true;
  const stopped = secret.stopped === true;
  const description = superseded
    ? "This request was replaced by a newer one for the same key. Use the newest card to provide it."
    : provided
    ? stopped
      ? "Saved securely."
      : secret.resumed
      ? "Saved securely. Your bot is continuing the task."
      : "Saved securely. Your bot will continue when its current turn settles."
    : declined
      ? `You chose not to provide this credential. ${productName()} could not resume the bot yet.`
      : custom && secret.reason ? secret.reason : secret.description;
  if (!custom && !isCredentialTargetId(secret.target)) return <SecretSettledRow label={secret.label} tone="off" status="This credential request is no longer supported." />;

  const notSent = (error: unknown) => answerFailed({ botId, threadId, messageId: message.id }, () => setLocalError(secretErrorLine(error)));

  const notifyProvided = async () => {
    await api(`${endpoint}/provided`, {
      method: "POST",
      body: JSON.stringify({ threadId }),
    });
  };

  const retryResume = async () => {
    if (saving) return;
    setSaving(true);
    setLocalError(null);
    try {
      await api(`${endpoint}/resume`, {
        method: "POST",
        body: JSON.stringify({ threadId }),
      });
    } catch (error) {
      notSent(error);
    } finally {
      setSaving(false);
    }
  };

  // Kept behind the card on the server, never in Settings; saving it resumes the bot, and no product event names it.
  const saveCustom = async () => {
    if (saving || !value.trim()) return;
    setSaving(true);
    setLocalError(null);
    try {
      // A password goes as typed: a mailbox's can begin or end with a space.
      const typed = login ? JSON.stringify({ password: value, totp: totp.trim() }) : email || backup ? value : value.trim();
      const keep = !email && !backup && remember;
      const send = async (key: CardSealKey) => {
        const sealed = await sealCardSecret(typed, key, { botId, threadId, messageId: message.id, requestKey: secret.requestKey, remember: keep });
        return api(`${endpoint}/save`, { method: "POST", body: JSON.stringify(email ? { threadId, sealed, address: address.trim(), ...server }
          : login ? { threadId, sealed, remember: keep, username: username.trim() } : { threadId, sealed, remember: keep }) });
      };
      const prepared = await api(`${endpoint}/save`, { method: "POST", body: JSON.stringify({ threadId, prepare: true }) }) as { sealKey: CardSealKey };
      try {
        await send(prepared.sealKey);
      } catch (error) {
        // The server restarted between the two steps: seal once more for its new key.
        const fresh = (error as { body?: { sealKey?: CardSealKey } }).body?.sealKey;
        if (!fresh || fresh.keyId === prepared.sealKey.keyId) throw error;
        await send(fresh);
      }
      setValue("");
      setTotp("");
      setAgain("");
      returnFocusToComposer();
    } catch (error) {
      if ((error as { body?: { needsServer?: unknown } }).body?.needsServer === true) setNeedsServer(true);
      // what was typed stays in the fields, so trying again is one press
      notSent(error);
    } finally {
      setSaving(false);
    }
  };

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    if (custom) return saveCustom();
    if (saving || (!value.trim() && !savedLocally)) return;
    setSaving(true);
    setLocalError(null);
    try {
      if (!savedLocally && secret.target !== CUSTOM_SECRET_TARGET) {
        const next = value.trim();
        const target = secret.target;
        if (isConfigCredentialTarget(target)) await saveKey(desktopCredentialSlot(target), next, credentialConfigPatch(target, next) as Record<string, unknown>);
        else await connectOnePassword(next, request);
        setValue("");
        setSavedLocally(true);
      }
      await notifyProvided();
      returnFocusToComposer();
    } catch (error) {
      notSent(error);
    } finally {
      setSaving(false);
    }
  };

  const dismiss = () => {
    void api(`${endpoint}/dismiss`, {
      method: "POST",
      body: JSON.stringify({ threadId }),
    }).catch(notSent);
  };

  if (superseded) {
    return <SecretSettledRow label={secret.label} tone="off" title={description} status={t("secretCard.replaced", { label: secret.label })} />;
  }

  if (stopped && !provided) {
    return <SecretSettledRow label={secret.label} tone="off" title={secret.description} status={t("secretCard.stopped", { label: secret.label })} />;
  }

  if (secret.backup) {
    const waiting = secret.backup === "waiting";
    return (
      <SecretSettledRow
        label={secret.label}
        tone={secret.backup === "failed" ? "failed" : secret.backup === "cancelled" ? "off" : "done"}
        status={secret.backup === "cancelled" ? t("secretCard.cancelled", { label: secret.label }) : t(`secretCard.backup.${secret.backup}`)}
        action={waiting && <button type="button" onClick={dismiss} className={ASK_QUIET_BUTTON}>{t("common.cancel")}</button>}
      />
    );
  }

  if (provided || declined) {
    const retry = !secret.resumed && !stopped && error ? (
      <button type="button" onClick={() => void retryResume()} disabled={saving} className={cn(ASK_QUIET_BUTTON, "text-accent-text")}>
        {saving ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        {t("secretCard.tryAgain")}
      </button>
    ) : undefined;
    const status = declined
      ? t("secretCard.cancelled", { label: secret.label })
      : t(secret.kept === "once" ? "secretCard.usedOnce" : "secretCard.saved", { label: secret.label });
    return (
      <SecretSettledRow
        label={secret.label}
        tone={error && !secret.resumed && !stopped ? "failed" : declined ? "off" : "done"}
        title={description}
        status={status}
        action={retry}
        detail={error && <span role="alert" className="mt-1 block text-[13px] leading-[18px] text-danger">{t("secretCard.resumeFailed")}: {error}</span>}
      />
    );
  }

  const submit = cardPrimary();
  const passwordsDiffer = backup && again.length >= value.length && again !== value;
  const note = backup ? t("secretCard.backup.note") : !custom ? t("secretCard.ref") : email ? t("secretCard.email") : login ? t("secretCard.login") : secret.delivery === "file" ? t("secretCard.file") : t("secretCard.ref");
  return (
    <AskCard
      ariaLabel={secret.label}
      source={{ icon: <Icon name="key" size={12} />, label: t("secretCard.title") }}
      title={secret.label}
      explanation={description}
      onDismiss={dismiss}
      dismissLabel="Not now"
      quiet
    >
      {onlyOnHost ? (
        <div className="text-[13px] leading-relaxed text-ink-secondary">
          This key must be saved on the host computer. Open this conversation on the host to continue securely.
        </div>
      ) : (
        <form onSubmit={(event) => void save(event)}>
          <TakesOfferedSecret cardId={message.id} onTake={setValue} />
          {email && (
            <input type="email" autoComplete="off" spellCheck={false} dir="ltr" value={address} onChange={(event) => setAddress(event.target.value)} placeholder={t("secretCard.emailAddress")} disabled={saving} aria-label={t("secretCard.emailAddress")} className={cn(CARD_FIELD, "mb-2 w-full")} />
          )}
          {login && (
            <input type="text" name="username" autoComplete="off" spellCheck={false} dir="ltr" value={username} onChange={(event) => setUsername(event.target.value)}
              placeholder={t("secretCard.username")} disabled={saving} aria-label={t("secretCard.username")} maxLength={512} className={cn(CARD_FIELD, "mb-2 w-full")} />
          )}
          <input
            data-secret-card-field={message.id}
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            dir="ltr"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={login ? t("secretCard.password") : backup ? t("settings.w6c.backup.passwordPlaceholder") : secret.placeholder}
            disabled={saving || savedLocally}
            aria-label={login ? t("secretCard.password") : secret.label}
            className={cn(CARD_FIELD, "w-full")}
          />
          {backup && (
            <input type="password" autoComplete="new-password" dir="ltr" value={again} onChange={(event) => setAgain(event.target.value)} maxLength={1024}
              placeholder={t("backup.confirmPassword")} disabled={saving} aria-label={t("backup.confirmPassword")} className={cn(CARD_FIELD, "mt-2 w-full")} />
          )}
          {needsServer && <div className="mt-2"><EmailServerInputs value={server} onChange={setServer} className={cn(CARD_FIELD, "w-full")} /></div>}
          {login && (
            <input type="password" name="totp" autoComplete="off" spellCheck={false} dir="ltr" value={totp} onChange={(event) => setTotp(event.target.value)}
              placeholder={t("logins.totp")} disabled={saving} aria-label={t("logins.totp")} title={t("logins.totpHint")} maxLength={2048} className={cn(CARD_FIELD, "mt-2 w-full")} />
          )}
          {((custom && !email && !backup) || secret.helpUrl) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-4 text-ink-tertiary">
              {custom && !email && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-ink-secondary pointer-coarse:min-h-11" data-secret-remember="">
                  <Toggle checked={remember} disabled={saving} onClick={() => setRemember((on) => !on)} />
                  {t("secretCard.saveToVault")}
                </label>
              )}
              {secret.helpUrl && (
                <a href={secret.helpUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent-text hover:underline">
                  Where to get this key <ExternalLink size={11} />
                </a>
              )}
            </div>
          )}
          {error && <p role="alert" className="mt-2 text-[13px] leading-[18px] text-danger">{error}</p>}
          <div className="mt-4 flex items-center gap-3">
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] leading-4 text-ink-tertiary">
              <LockKeyhole size={12} aria-hidden="true" className="shrink-0" />
              {passwordsDiffer ? <span role="alert" className="min-w-0 text-danger">{t("secretCard.backup.differ")}</span> : <span className="min-w-0">{note}</span>}
            </span>
            <button type="submit" disabled={saving || (!value.trim() && !savedLocally) || (email && !address.trim()) || (backup && (value.length < 12 || again !== value))} className={submit.className} style={submit.style}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {savedLocally ? "Continue task" : backup ? t("secretCard.backup.make") : custom ? t("secretCard.submit") : "Save securely"}
            </button>
          </div>
        </form>
      )}
      {onlyOnHost && error && <p role="alert" className="mt-2 text-[13px] leading-[18px] text-danger">{error}</p>}
    </AskCard>
  );
}
