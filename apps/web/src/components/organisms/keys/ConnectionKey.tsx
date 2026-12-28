import { useState } from "react";
import { CircleAlert } from "@/icons";
import { providerOfInstance } from "../../../../../../packages/shared/model-providers";
import { ApiError, useStore, type InstanceInfo } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { cn } from "@/lib/cn";
import { needsSignIn } from "@/lib/engine-needs";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { KeptVersions } from "@/components/organisms/settings/KeptRows";
import { KeyCheckNote } from "./KeyCheckNote";
import { KeyInput, KeyStatusChip, MaskedKey } from "./KeyRow";
import { keyCheckView, type KeyCheckAnswer, type KeyCheckView } from "./key-check-view";
import { changeConnectionKey, cleanKey, looksLikeKey } from "./key-save";

export function ConnectionKey({ instance, className }: { instance: InstanceInfo; className?: string }) {
  const api = useDeviceApi();
  const { dispatch } = useStore();
  const [replacing, setReplacing] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [check, setCheck] = useState<KeyCheckView | null>(null);
  const label = t("apiInstances.key");
  const works = instance.addedConnection?.key === "saved" && !needsSignIn(instance);

  const viewOf = (answer: KeyCheckAnswer): KeyCheckView => {
    const view = keyCheckView(answer, instance.displayName);
    return { ...view, confirm: view.confirm || view.outcome === "wrong_model" };
  };
  const edit = (value: string) => {
    setDraft(value);
    setProblem(null);
    setCheck(null);
  };
  const close = () => {
    setReplacing(false);
    setReplaced(true);
    edit("");
  };
  const save = async (raw: string, { saveKeyAnyway = false } = {}) => {
    const key = cleanKey(raw);
    if (busy || !key) return;
    if (!looksLikeKey(key)) {
      setProblem(t("keys.notAKey"));
      return;
    }
    setBusy(true);
    setProblem(null);
    if (!saveKeyAnyway) setCheck(null);
    try {
      const { instances, keyCheck } = await changeConnectionKey(instance.instanceId, key, { saveKeyAnyway }, api);
      dispatch({ type: "instances", instances });
      close();
      if (keyCheck) setCheck(viewOf(keyCheck));
    } catch (cause) {
      const refused = cause instanceof ApiError ? cause.body?.keyCheck as KeyCheckAnswer | undefined : undefined;
      if (refused) setCheck(viewOf(refused));
      else setProblem(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-connection-key={instance.addedConnection?.key} role="group" aria-label={label} className={cn("flex flex-col gap-1.5", className)}>
      {works && <KeyStatusChip status={{ tone: "ok", text: t("keys.connected") }} className="gap-1.5 px-2.5" />}
      {works && !replacing ? (
        <div className="flex flex-wrap items-center gap-2">
          <MaskedKey saved={{ configured: true }} label={label} />
          <button type="button" data-key-replace className="ui-button" autoFocus={replaced} onClick={() => { edit(""); setReplacing(true); }}>{t("keys.row.replace")}</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <KeyInput
            value={draft}
            onChange={(event) => edit(event.target.value)}
            onPaste={(event) => {
              const pasted = cleanKey(event.clipboardData.getData("text"));
              if (busy || !pasted) return;
              event.preventDefault();
              edit(pasted);
              if (looksLikeKey(pasted)) void save(pasted);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void save(draft);
              } else if (event.key === "Escape" && replacing) {
                event.preventDefault();
                event.stopPropagation();
                close();
              }
            }}
            readOnly={busy}
            autoFocus={replacing}
            placeholder={t("keys.row.newKey")}
            aria-label={label}
          />
          <span className="ms-auto flex shrink-0 items-center gap-2">
            <button type="button" data-key-save className="ui-button ui-button-primary" disabled={!draft.trim() || busy} onClick={() => void save(draft)}>
              <SteadyLabel words={[t("common.checking"), t("common.save")]}>{busy ? t("common.checking") : t("common.save")}</SteadyLabel>
            </button>
            {replacing && <button type="button" className="ui-button" disabled={busy} onClick={close}>{t("common.cancel")}</button>}
          </span>
        </div>
      )}
      {problem && (
        <p role="alert" className="m-0 flex gap-1.5 px-2.5 text-[12px] leading-4 text-danger">
          <CircleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
          <span>{problem}</span>
        </p>
      )}
      {check && (
        <div className="px-2.5">
          <KeyCheckNote view={check} keyHref={providerOfInstance(instance)?.keyUrl} busy={busy} onSaveAnyway={() => void save(draft, { saveKeyAnyway: true })} />
        </div>
      )}
      <KeptVersions of="key" entry={`instances.${instance.instanceId}`} />
    </div>
  );
}
