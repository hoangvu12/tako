import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "@/icons";
import { useStore, type ConfigStatus } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { putConfig } from "@/lib/sealed-send";
import { TextField } from "@/components/atoms/TextField";
import { Spinner } from "@/components/atoms/Spinner";
import { PasswordField } from "@/components/atoms/PasswordField";
import { Button } from "@/components/atoms/Button";
import { Switch } from "@/components/atoms/Switch";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import { KEY_TEXT } from "./KeyRow";
import { cleanKey, looksLikeKey } from "./key-save";
import { friendlyError } from "@/lib/plain-error";

/** Security: write-only; the server returns names, never keys, and hands the keys to OpenCode alone. */
export function OpenCodeProviderKeys() {
  const api = useDeviceApi();
  const { state, dispatch } = useStore();
  const names = state.config?.opencodeGo?.providerKeys ?? [];
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = adding || removing !== null;

  const put = (target: string, value: string) =>
    putConfig({ opencodeGo: { providerKeys: { [target]: value } } }, api)
      .then((status: ConfigStatus) => dispatch({ type: "configStatus", config: status }));

  const add = () => {
    const target = name.trim().toUpperCase();
    const value = cleanKey(key);
    if (busy || !target || !value) return;
    if (!looksLikeKey(value)) {
      setError(t("keys.notAKey"));
      return;
    }
    setAdding(true);
    setError(null);
    put(target, value)
      .then(() => { setName(""); setKey(""); })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setAdding(false));
  };

  const remove = (target: string) => {
    if (busy) return;
    setRemoving(target);
    setError(null);
    put(target, "")
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setRemoving(null));
  };

  return (
    <div data-opencode-provider-keys className="flex flex-col gap-2">
      <p className="px-2.5 text-[12px] leading-4 text-ink-secondary">
        {t("settings.w6b.opencode.providersHint").split("{command}").flatMap((part, index) =>
          index === 0 ? [part] : [<code key={index} className="font-mono">opencode auth login</code>, part])}
      </p>
      {names.map((saved) => (
        <div key={saved} data-opencode-provider-key={saved} className="flex flex-wrap items-center gap-2">
          <span className={cn(KEY_TEXT, "text-ink")}>{saved}</span>
          <Button busy={removing === saved}
            onClick={() => remove(saved)}
            disabled={busy}
            aria-label={t("keys.opencode.otherProviders.removeAria", { name: saved })}
          >
            {t("keys.row.remove")}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <TextField
        value={name}
        onValueChange={(next) => { setError(null); setName(next); }}
        onEnter={add}
        disabled={busy}
        placeholder="VENICE_API_KEY"
        aria-label={t("keys.opencode.otherProviders.name")}
        autoComplete="off"
        spellCheck={false}
        className="min-w-[min(100%,10rem)] flex-1"
      />
        <PasswordField
          value={key}
          onValueChange={(next) => { setError(null); setKey(next); }}
          onEnter={add}
          showLabel={t("keys.row.show")}
          disabled={busy}
          placeholder={t("keys.opencode.otherProviders.keyPlaceholder")}
          aria-label={t("keys.opencode.otherProviders.key")}
          autoComplete="off"
          className="min-w-[min(100%,10rem)] flex-1"
        />
        <Button look="primary" busy={adding} onClick={add} disabled={busy || !name.trim() || !key.trim()}>
          {t("common.save")}
        </Button>
      </div>
      {error && <div role="alert" className="px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

export function AnthropicEveryClaudeBot() {
  const api = useDeviceApi();
  const { state, dispatch } = useStore();
  const [error, setError] = useState<string | null>(null);
  if (!state.config?.anthropic?.configured) return null;
  const on = state.config.anthropic.everyClaudeBot === true;
  const toggle = () => {
    setError(null);
    return api("/api/config", { method: "PUT", body: JSON.stringify({ anthropic: { everyClaudeBot: !on } }) })
      .then((status: ConfigStatus) => dispatch({ type: "configStatus", config: status }))
      .catch((e: unknown) => setError(friendlyError(e)));
  };
  return (
    <div data-anthropic-every-claude-bot className="flex flex-col gap-1.5">
      <div className="flex items-start gap-3 px-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] leading-[18px] text-ink">{t("keys.anthropic.everyBot")}</div>
          <div className="text-[12px] leading-4 text-ink-secondary">{on ? t("keys.anthropic.everyBotOn") : t("keys.anthropic.everyBotOff")}</div>
        </div>
        <Switch checked={on} onCheckedChange={toggle} aria-label={t("keys.anthropic.everyBot")} />
      </div>
      {on && (
        <p className="flex gap-1.5 px-2.5 text-[12px] leading-4 text-warning">
          <TriangleAlert size={13} className="mt-px shrink-0" aria-hidden="true" />
          <span>{t("keys.anthropic.warning")}</span>
        </p>
      )}
      {error && <div role="alert" className="px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

export function OpenAiCompatUrl() {
  const api = useDeviceApi();
  const { state, dispatch } = useStore();
  const saved = state.config?.openaiCompat?.url ?? "";
  const [value, setValue] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);
  useEffect(() => { setValue(saved); }, [saved]);
  const dirty = value.trim() !== saved;

  const save = () => {
    if (savingRef.current || !dirty) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    api("/api/config", { method: "PUT", body: JSON.stringify({ openaiCompat: { url: value.trim() } }) })
      .then((status: ConfigStatus) => dispatch({ type: "configStatus", config: status }))
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => { savingRef.current = false; setSaving(false); });
  };

  return (
    <div className="flex flex-col gap-1">
      <div className={fieldLabelCls}>{t("keys.openaiCompat.url")}</div>
      <TextField
        type="url"
        value={value}
        onValueChange={setValue}
        onBlur={save}
        onEnter={save}
        placeholder="https://api.groq.com/openai/v1"
        aria-label={t("keys.openaiCompat.url")}
        spellCheck={false}
        end={<>{saving && <Spinner />}</>}
      />
      <p className="px-2.5 text-[12px] leading-4 text-ink-secondary">{t("keys.openaiCompat.urlHint")}</p>
      {error && <div role="alert" className="px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}
