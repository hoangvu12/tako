import { useEffect, useRef, useState } from "react";

import { useStore } from "@/state/store";
import { useBotDeviceConfigSaver } from "@/lib/config-saver";
import { useDeviceApi } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { PasswordField } from "@/components/atoms/PasswordField";
import { TextLink } from "@/components/atoms/TextButton";
import { keyEntry } from "@/components/organisms/keys/key-catalog";
import { looksLikeKey, tregVerdict } from "@/components/organisms/keys/key-save";
import { AccountRow, FormField, SubmitRow } from "./detail-kit";
import { Group } from "./window-parts";
import { friendlyError } from "@/lib/plain-error";

const TREG = keyEntry("treg").target!;

export function XCard() {
  const { state, dispatch } = useStore();
  const request = useDeviceApi();
  const saveConfig = useBotDeviceConfigSaver(dispatch);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);
  const saveAfterPaste = useRef(false);
  const ownConfigured = state.config?.treg?.configured === true;

  const test = async () => {
    setBusy("test");
    setVerdict(null);
    try {
      const result = await request("/api/keys/test", { method: "POST", body: JSON.stringify({ provider: "treg" }) });
      setVerdict(tregVerdict(result));
    } catch (cause) {
      setVerdict(friendlyError(cause));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    const value = key.trim();
    if (busy) return;
    if (!value) return setError(t("connectApps.field.required", { field: t("keys.treg.label") }));
    if (!looksLikeKey(value)) return setError(t("keys.notAKey"));
    setBusy("save");
    setError(null);
    setVerdict(null);
    try {
      await saveConfig(TREG.patch(value, !ownConfigured));
      setKey("");
      await test();
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setBusy((current) => (current === "save" ? null : current));
    }
  };

  const remove = async () => {
    setVerdict(null);
    await saveConfig(TREG.patch("", false));
  };

  useEffect(() => {
    if (!saveAfterPaste.current) return;
    saveAfterPaste.current = false;
    void save();
  });

  return (
    <div data-app-tile="x" data-x-state={ownConfigured ? "own" : "none"}>
      {ownConfigured ? (
        <Group title={t("connectApps.accounts")}>
          <AccountRow name={t("apps.x.own")} hint={verdict ?? t("connectApps.x.billed")} busy={busy !== null} leaving={t("connectApps.x.leaving")} disconnectLabel={t("apps.x.remove")} onDisconnect={remove}>
            <Button size="row" busy={busy === "test"} busyLabel={t("common.checking")} disabled={busy !== null} onClick={() => void test()}>{t("keys.test")}</Button>
          </AccountRow>
        </Group>
      ) : (
        <Group>
          <form data-x-key-form="" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <div className="ca-form">
              <FormField label={t("keys.treg.label")} help={t("apps.x.addKeyHelp")}>
                {(control) => (
                  <PasswordField {...control} autoComplete="off" showLabel={t("keys.row.show")} placeholder={t("keys.treg.placeholder")} value={key} disabled={busy === "save"}
                    onValueChange={(next) => { setError(null); setKey(next); }} onPaste={() => { saveAfterPaste.current = true; }} />
                )}
              </FormField>
              <div><TextLink href={TREG.href} target="_blank" rel="noopener noreferrer">{t("keys.treg.link")}</TextLink></div>
            </div>
            <SubmitRow problem={error} busy={busy === "save"} busyHint={t("tokenApps.checking")} label={t("connectors.action.connect")} />
          </form>
        </Group>
      )}
    </div>
  );
}
