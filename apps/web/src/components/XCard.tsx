import { useEffect, useRef, useState } from "react";

import { useStore } from "@/state/store";
import { useBotDeviceConfigSaver } from "@/lib/config-saver";
import { useDeviceApi } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { keyEntry } from "./keys/key-catalog";
import { looksLikeKey, tregVerdict } from "./keys/key-save";
import { Pill } from "./connect-apps/AppRow";
import { AccountRow, FormField, SubmitRow } from "./connect-apps/detail-kit";
import { Group } from "./connect-apps/window-parts";
import { friendlyError } from "@/lib/plain-error";

const TREG_URL = "https://treg.to";
const TREG = keyEntry("treg").target!;

export function XCard() {
  const { state, dispatch } = useStore();
  const request = useDeviceApi();
  const { saveKey } = useBotDeviceConfigSaver(dispatch);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);
  const mounted = useRef(true);
  const saveAfterPaste = useRef(false);
  const ownConfigured = state.config?.treg?.configured === true;

  useEffect(() => () => { mounted.current = false; }, []);

  const test = async () => {
    setBusy("test");
    setVerdict(null);
    try {
      const result = await request("/api/keys/test", { method: "POST", body: JSON.stringify({ provider: "treg" }) });
      if (mounted.current) setVerdict(tregVerdict(result));
    } catch (cause) {
      if (mounted.current) setVerdict(friendlyError(cause));
    } finally {
      if (mounted.current) setBusy(null);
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
      await saveKey(TREG.slot, value, TREG.patch(value, !ownConfigured));
      if (!mounted.current) return;
      setKey("");
      await test();
    } catch (cause) {
      if (mounted.current) setError(friendlyError(cause));
    } finally {
      if (mounted.current) setBusy((current) => (current === "save" ? null : current));
    }
  };

  const remove = async () => {
    setVerdict(null);
    await saveKey(TREG.slot, "", TREG.patch("", false));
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
            <Pill label={busy === "test" ? t("common.checking") : t("keys.test")} widthReservedFor={[t("common.checking"), t("keys.test")]} disabled={busy !== null} onClick={() => void test()} />
          </AccountRow>
        </Group>
      ) : (
        <Group>
          <form data-x-key-form="" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <div className="ca-form">
              <FormField label={t("keys.treg.label")} type="password" placeholder={t("keys.treg.placeholder")} value={key} disabled={busy === "save"} help={t("apps.x.addKeyHelp")}
                onChange={(event) => { setError(null); setKey(event.target.value); }} onPaste={() => { saveAfterPaste.current = true; }} />
              <a href={TREG_URL} target="_blank" rel="noopener noreferrer" className="ca-link">{t("keys.treg.link")}</a>
            </div>
            <SubmitRow problem={error} busy={busy === "save"} busyHint={t("tokenApps.checking")} label={t("connectors.action.connect")} />
          </form>
        </Group>
      )}
    </div>
  );
}
