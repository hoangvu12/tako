import { useState } from "react";
import { LM_STUDIO_PLACEHOLDER_KEY } from "../../../../../../packages/shared/model-providers";
import { Plus } from "@/icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { useModelServerActions } from "@/state/server-data/ai-apps";
import { t } from "@/lib/i18n";
import { addedServers } from "@/lib/openai-compat-endpoints";
import { cn } from "@/lib/cn";
import { TextField } from "@/components/atoms/TextField";
import { PasswordField } from "@/components/atoms/PasswordField";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { Button } from "@/components/atoms/Button";
import { KeyCheckNote } from "@/components/organisms/keys/KeyCheckNote";
import { keyCheckView, type KeyCheckView } from "@/components/organisms/keys/key-check-view";
import { useServerKeyCheck } from "@/components/organisms/keys/key-save";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { fieldRowCls, ItemRow, rowCls } from "@/components/molecules/ListRows";
import { Dropdown } from "@/components/molecules/Dropdown";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import { friendlyError } from "@/lib/plain-error";

export function modelIds(text: string): string[] {
  return [...new Set(text.split(/[,，、\s]+/).map((id) => id.trim()).filter(Boolean))];
}

export const REPLY_WAIT_CHOICES = [5, 10, 20, 30, 60] as const;
export const GEMINI_PRESET = { name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai" } as const;

function ReplyWaitSelect({ server, disabled, onPick }: { server: InstanceInfo; disabled: boolean; onPick: (minutes: number | null) => void }) {
  return (
    <Dropdown
      value={String(server.replyWaitMinutes ?? "")}
      onValueChange={(minutes) => onPick(minutes ? Number(minutes) : null)}
      disabled={disabled}
      label={t("apiInstances.replyWaitFor", { name: server.displayName })}
      title={t("apiInstances.replyWaitHint")}
      options={[
        { value: "", label: t("apiInstances.replyWaitDefault") },
        ...[...new Set([...REPLY_WAIT_CHOICES, ...(server.replyWaitMinutes ? [server.replyWaitMinutes] : [])])].sort((a, b) => a - b)
          .map((minutes) => ({ value: String(minutes), label: t("apiInstances.replyWaitMinutes", { minutes: String(minutes) }) })),
      ]}
    />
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
  const { setReplyWait } = useModelServerActions();
  const { state } = useStore();
  const { busy, error, run } = useServerCall();
  const server = state.instances.find((instance) => instance.instanceId === "openaiCompat" && instance.driverKind === "openai-compat");
  if (!server || !state.config?.openaiCompat?.url) return null;
  return (
    <div className="flex flex-col gap-1">
      <ReplyWaitSelect server={server} disabled={busy !== null} onPick={(minutes) => run("other", () => setReplyWait(server.instanceId, minutes))} />
      <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.replyWaitHint")}</p>
      {error && <div role="alert" className="px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

export function OtherOpenAiCompatServers() {
  const actions = useModelServerActions();
  const checkServerKey = useServerKeyCheck();
  const servers = addedServers(useStore().state.instances);
  const { busy, setBusy, error, setError, run } = useServerCall();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [models, setModels] = useState("");
  const [check, setCheck] = useState<KeyCheckView | null>(null);
  const ready = Boolean(name.trim() && url.trim() && key.trim());
  const edit = (setter: (value: string) => void) => (value: string) => { setter(value); setCheck(null); };

  const remove = async (server: InstanceInfo) => {
    if (!(await askConfirm({ title: t("accounts.removeTitle", { name: server.displayName }), body: t("apiInstances.removeBody"), confirmLabel: t("accounts.remove") }))) return;
    run("other", () => actions.remove(server.instanceId));
  };

  const verify = async (): Promise<KeyCheckView | null> => {
    setBusy("add");
    setError(null);
    try {
      const answer = await checkServerKey({ key: key.trim(), url: url.trim(), model: modelIds(models)[0] });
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
      () => actions.add({ displayName: name.trim(), url: url.trim(), key: key.trim(), ...(modelIds(models).length ? { models: modelIds(models) } : {}) }),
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
            onPick={(minutes) => run("other", () => actions.setReplyWait(server.instanceId, minutes))}
          />
          <IconButton square size="row" label={t("apiInstances.refreshModels", { name: server.displayName })} disabled={busy !== null}
            onClick={() => run("other", () => actions.refreshModels(server.instanceId))}><Icon name="refresh" size={14} /></IconButton>
          <IconButton square size="row" label={t("apiInstances.remove", { name: server.displayName })} disabled={busy !== null} onClick={() => void remove(server)} className="-me-[7px]"><Icon name="trash" size={14} /></IconButton>
        </ItemRow>
      ))}
      <div className={fieldRowCls}>
        <Button
          onClick={() => { setName(GEMINI_PRESET.name); setUrl(GEMINI_PRESET.url); }}
          disabled={busy !== null} className="self-start">
          {t("apiInstances.geminiPreset")}
        </Button>
        {url.trim() === GEMINI_PRESET.url && <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.geminiKeyHint")}</p>}
        <TextField value={name} onValueChange={edit(setName)} placeholder={t("apiInstances.name")} aria-label={t("apiInstances.name")}
          spellCheck={false} disabled={busy !== null} />
        <TextField type="url" value={url} onValueChange={edit(setUrl)} placeholder="https://api.example.com/v1" aria-label={t("apiInstances.url")}
          spellCheck={false} disabled={busy !== null} />
        <PasswordField value={key} onValueChange={edit(setKey)} showLabel={t("keys.row.show")} placeholder={t("apiInstances.key")} aria-label={t("apiInstances.key")}
          autoComplete="off" disabled={busy !== null} />
        <TextField value={models} onValueChange={edit(setModels)} placeholder={t("apiInstances.models")} aria-label={t("apiInstances.models")}
          spellCheck={false} disabled={busy !== null} />
        <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.modelsHint")}</p>
        {check && (
          <KeyCheckNote view={check} busy={busy !== null} saveAnywayLabel={t("apiInstances.addAnyway")}
            onSaveAnyway={() => void add(true)} onUseModel={(model) => { setModels(model); setCheck(null); }} />
        )}
        <Button icon={<Plus aria-hidden="true" />} busy={busy === "add"} busyLabel={t("apiInstances.adding")}
          onClick={() => void add()}
          disabled={busy !== null || !ready} className="self-start">
          {t("apiInstances.add")}
        </Button>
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
  const actions = useModelServerActions();
  const added = addedServers(useStore().state.instances);
  const { busy, error, run } = useServerCall();
  const [port, setPort] = useState("1234");
  const [token, setToken] = useState("");
  const url = lmStudioBaseUrl(port);
  const present = Boolean(url && added.some((server) => server.url === url));

  const add = () => {
    if (!url || present) return;
    run("add", () => actions.add({ displayName: "LM Studio", url, key: token.trim() || LM_STUDIO_PLACEHOLDER_KEY, catalog: "lmstudio" }), () => setToken(""));
  };

  return (
    <div>
      <p className="px-2.5 text-[12px] leading-4 text-ink-secondary">{t("lmStudio.desc")}</p>
      <div className="mt-2 flex flex-col gap-1.5">
        <label className="flex flex-col gap-1">
          <span className={fieldLabelCls}>{t("lmStudio.port")}</span>
          <TextField
            inputMode="numeric"
            value={port}
            onValueChange={setPort}
            aria-label={t("lmStudio.port")}
            spellCheck={false}
            disabled={busy !== null}
          />
        </label>
        <PasswordField
          showLabel={t("keys.row.show")}
          value={token}
          onValueChange={setToken}
          placeholder={t("lmStudio.token")}
          aria-label={t("lmStudio.token")}
          autoComplete="off"
          disabled={busy !== null}
        />
        <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("lmStudio.tokenHint")}</p>
        {url && <p className="m-0 truncate px-2.5 font-mono text-[12px] leading-4 text-ink-secondary">{url}</p>}
        <Button icon={<Plus aria-hidden="true" />} busy={busy === "add"} busyLabel={t("lmStudio.adding")}
          onClick={add}
          disabled={busy !== null || !url || present} className="self-start">
          {t("lmStudio.add")}
        </Button>
        {present && <p className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary">{t("lmStudio.added")}</p>}
      </div>
      {error && <div role="alert" className="mt-1 px-2.5 text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}
