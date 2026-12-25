import { useState } from "react";
import { LM_STUDIO_PLACEHOLDER_KEY } from "../../../../packages/shared/model-providers";
import { Loader2, Plus } from "../icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { addedServers } from "@/lib/openai-compat-endpoints";
import { cn } from "@/lib/cn";
import { KEY_FIELD } from "./keys/KeyRow";
import { KeyCheckNote } from "./keys/KeyCheckNote";
import { keyCheckView, type KeyCheckView } from "./keys/key-check-view";
import { checkKey } from "./keys/key-save";
import { askConfirm } from "./ConfirmDialog";
import { fieldRowCls, ItemRow, rowCls } from "./ListRows";
import { Select } from "./Select";
import { fieldLabelCls, RowIconButton } from "./ui/GrokDialog";
import { SteadyLabel } from "./ui/SteadyLabel";
import { friendlyError } from "@/lib/plain-error";

export function modelIds(text: string): string[] {
  return [...new Set(text.split(/[,，、\s]+/).map((id) => id.trim()).filter(Boolean))];
}

const INPUT = cn(KEY_FIELD, "font-sans");
export const REPLY_WAIT_CHOICES = [5, 10, 20, 30, 60] as const;
/** Google's Gemini API speaks the OpenAI protocol here; the key comes from Google AI Studio. */
export const GEMINI_PRESET = { name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai" } as const;

const saveReplyWait = (request: ReturnType<typeof useDeviceApi>, instanceId: string, minutes: number | null): Promise<{ instances: InstanceInfo[] }> =>
  request(`/api/instances/${encodeURIComponent(instanceId)}`, { method: "PATCH", body: JSON.stringify({ replyWaitMinutes: minutes }) });

function ReplyWaitSelect({ server, disabled, onPick }: { server: InstanceInfo; disabled: boolean; onPick: (minutes: number | null) => void }) {
  return (
    <Select
      size="sm"
      className="shrink-0"
      value={server.replyWaitMinutes ?? ""}
      onChange={(event) => onPick(event.target.value ? Number(event.target.value) : null)}
      disabled={disabled}
      aria-label={t("apiInstances.replyWaitFor", { name: server.displayName })}
      title={t("apiInstances.replyWaitHint")}
    >
      <option value="">{t("apiInstances.replyWaitDefault")}</option>
      {[...new Set([...REPLY_WAIT_CHOICES, ...(server.replyWaitMinutes ? [server.replyWaitMinutes] : [])])].sort((a, b) => a - b).map((minutes) => (
        <option key={minutes} value={minutes}>{t("apiInstances.replyWaitMinutes", { minutes: String(minutes) })}</option>
      ))}
    </Select>
  );
}

function useServerCall() {
  const { dispatch } = useStore();
  const [busy, setBusy] = useState<"add" | "other" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (kind: "add" | "other", request: () => Promise<{ instances: InstanceInfo[] }>, onDone?: () => void) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    void request()
      .then(({ instances }) => {
        dispatch({ type: "instances", instances });
        onDone?.();
      })
      .catch((e: unknown) => setError(friendlyError(e, t("apiInstances.failed"))))
      .finally(() => setBusy(null));
  };
  return { busy, setBusy, error, setError, run };
}

export function BuiltInReplyWait() {
  const api = useDeviceApi();
  const { state } = useStore();
  const { busy, error, run } = useServerCall();
  const server = state.instances.find((instance) => instance.instanceId === "openaiCompat" && instance.driverKind === "openai-compat");
  if (!server || !state.config?.openaiCompat?.url) return null;
  return (
    <div className="flex flex-col gap-1">
      <ReplyWaitSelect server={server} disabled={busy !== null} onPick={(minutes) => run("other", () => saveReplyWait(api, server.instanceId, minutes))} />
      <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.replyWaitHint")}</p>
      {error && <div role="alert" className="px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

export function OtherOpenAiCompatServers() {
  const api = useDeviceApi();
  const servers = addedServers(useStore().state.instances);
  const { busy, setBusy, error, setError, run } = useServerCall();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [models, setModels] = useState("");
  const [check, setCheck] = useState<KeyCheckView | null>(null);
  const ready = Boolean(name.trim() && url.trim() && key.trim());
  const edit = (setter: (value: string) => void) => (event: { target: { value: string } }) => { setter(event.target.value); setCheck(null); };

  const remove = async (server: InstanceInfo) => {
    if (!(await askConfirm({ title: t("accounts.removeTitle", { name: server.displayName }), body: t("apiInstances.removeBody"), confirmLabel: t("accounts.remove") }))) return;
    run("other", () => api(`/api/instances/${encodeURIComponent(server.instanceId)}`, { method: "DELETE" }));
  };

  const verify = async (): Promise<KeyCheckView | null> => {
    setBusy("add");
    setError(null);
    try {
      const answer = await checkKey("openaiCompat", { key: key.trim(), url: url.trim(), ...(modelIds(models)[0] ? { model: modelIds(models)[0] } : {}) }, api);
      return keyCheckView(answer.answer, name.trim() || url.trim());
    } catch (cause) {
      setError(friendlyError(cause, t("apiInstances.failed")));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const add = async (anyway = false) => {
    if (!ready || busy) return;
    if (!(anyway && check?.confirm)) {
      const checked = await verify();
      if (!checked) return;
      if (!checked.address && (checked.blocks || checked.confirm)) {
        setCheck(checked);
        return;
      }
    }
    setCheck(null);
    run(
      "add",
      () => api("/api/instances/openai-compat", {
        method: "POST",
        body: JSON.stringify({ displayName: name.trim(), url: url.trim(), key: key.trim(), ...(modelIds(models).length ? { models: modelIds(models) } : {}) }),
      }),
      () => { setName(""); setUrl(""); setKey(""); setModels(""); },
    );
  };

  return (
    <div data-api-keys-other className="flex flex-col gap-0.5">
      <div className={cn(rowCls, "flex-col items-stretch justify-center gap-0")}>
        <p data-row-hint="" className="m-0 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.subtitle")}</p>
      </div>
      {servers.map((server) => (
        <ItemRow key={server.instanceId} title={server.displayName} hint={server.url}>
          <ReplyWaitSelect
            server={server}
            disabled={busy !== null}
            onPick={(minutes) => run("other", () => saveReplyWait(api, server.instanceId, minutes))}
          />
          <RowIconButton icon="refresh" label={t("apiInstances.refreshModels", { name: server.displayName })} disabled={busy !== null}
            onClick={() => run("other", () => api(`/api/instances/${encodeURIComponent(server.instanceId)}/refresh-models`, { method: "POST" }))} />
          <RowIconButton endsRow icon="trash" label={t("apiInstances.remove", { name: server.displayName })} disabled={busy !== null} onClick={() => void remove(server)} />
        </ItemRow>
      ))}
      <div className={fieldRowCls}>
        <button
          type="button"
          onClick={() => { setName(GEMINI_PRESET.name); setUrl(GEMINI_PRESET.url); }}
          disabled={busy !== null}
          className="ui-button self-start"
        >
          {t("apiInstances.geminiPreset")}
        </button>
        {url.trim() === GEMINI_PRESET.url && <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.geminiKeyHint")}</p>}
        <input value={name} onChange={edit(setName)} placeholder={t("apiInstances.name")} aria-label={t("apiInstances.name")}
          spellCheck={false} disabled={busy !== null} className={INPUT} />
        <input type="url" value={url} onChange={edit(setUrl)} placeholder="https://api.example.com/v1" aria-label={t("apiInstances.url")}
          spellCheck={false} disabled={busy !== null} className={cn(INPUT, "font-mono")} />
        <input type="password" value={key} onChange={edit(setKey)} placeholder={t("apiInstances.key")} aria-label={t("apiInstances.key")}
          autoComplete="off" disabled={busy !== null} className={cn(INPUT, "font-mono")} />
        <input value={models} onChange={edit(setModels)} placeholder={t("apiInstances.models")} aria-label={t("apiInstances.models")}
          spellCheck={false} disabled={busy !== null} className={cn(INPUT, "font-mono")} />
        <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.modelsHint")}</p>
        {check && (
          <KeyCheckNote view={check} busy={busy !== null} saveAnywayLabel={t("apiInstances.addAnyway")}
            onSaveAnyway={() => void add(true)} onUseModel={(model) => { setModels(model); setCheck(null); }} />
        )}
        <button
          type="button"
          onClick={() => void add()}
          disabled={busy !== null || !ready}
          className="ui-button self-start"
        >
          {busy === "add" ? <Loader2 size={12} aria-hidden="true" className="animate-spin" /> : <Plus size={12} aria-hidden="true" />}
          <SteadyLabel words={[t("apiInstances.adding"), t("apiInstances.add")]}>{busy === "add" ? t("apiInstances.adding") : t("apiInstances.add")}</SteadyLabel>
        </button>
        {error && <div role="alert" className="px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
      </div>
    </div>
  );
}

export function lmStudioBaseUrl(port: string): string | null {
  const text = port.trim();
  if (!/^[1-9]\d{0,4}$/.test(text)) return null;
  const value = Number(text);
  if (value > 65535) return null;
  return `http://127.0.0.1:${value}/v1`;
}

export function LmStudioServer() {
  const api = useDeviceApi();
  const added = addedServers(useStore().state.instances);
  const { busy, error, run } = useServerCall();
  const [port, setPort] = useState("1234");
  const [token, setToken] = useState("");
  const url = lmStudioBaseUrl(port);
  const present = Boolean(url && added.some((server) => server.url === url));

  const add = () => {
    if (!url || present) return;
    run("add", () => api("/api/instances/openai-compat", {
      method: "POST",
      body: JSON.stringify({
        displayName: "LM Studio",
        url,
        key: token.trim() || LM_STUDIO_PLACEHOLDER_KEY,
        catalog: "lmstudio",
      }),
    }), () => setToken(""));
  };

  return (
    <div>
      <p className="px-2.5 text-[12px] leading-4 text-ink-secondary">{t("lmStudio.desc")}</p>
      <div className="mt-2 flex flex-col gap-1.5">
        <label className="flex flex-col gap-1">
          <span className={fieldLabelCls}>{t("lmStudio.port")}</span>
          <input
            inputMode="numeric"
            value={port}
            onChange={(event) => setPort(event.target.value)}
            aria-label={t("lmStudio.port")}
            spellCheck={false}
            disabled={busy !== null}
            className={cn(INPUT, "font-mono")}
          />
        </label>
        <input
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder={t("lmStudio.token")}
          aria-label={t("lmStudio.token")}
          autoComplete="off"
          disabled={busy !== null}
          className={cn(INPUT, "font-mono")}
        />
        <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("lmStudio.tokenHint")}</p>
        {url && <p className="m-0 truncate px-2.5 font-mono text-[12px] leading-4 text-ink-secondary">{url}</p>}
        <button
          type="button"
          onClick={add}
          disabled={busy !== null || !url || present}
          className="ui-button self-start"
        >
          {busy ? <Loader2 size={12} aria-hidden="true" className="animate-spin" /> : <Plus size={12} aria-hidden="true" />}
          <SteadyLabel words={[t("lmStudio.adding"), t("lmStudio.add")]}>{busy ? t("lmStudio.adding") : t("lmStudio.add")}</SteadyLabel>
        </button>
        {present && <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("lmStudio.added")}</p>}
      </div>
      {error && <div role="alert" className="mt-1 px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}
