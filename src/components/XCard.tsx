import { useEffect, useRef, useState } from "react";

import { api, useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { looksLikeKey, saveCredential, tregVerdict } from "./keys/key-save";
import { KitActions, KitBody, KitButton, KitField, KitStatus, KitText } from "./connect-apps/detail-kit";
import { friendlyError } from "@/lib/plain-error";

const TREG_URL = "https://treg.to";

/** X (Twitter) on its Connect Apps page, through the person's own treg key. */
export function XCard({ onConnection }: {
  /** true while bots have the X tools, false otherwise, null until the config has loaded */
  onConnection?: (connected: boolean | null) => void;
}) {
  const { state, dispatch } = useStore();
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);
  const mounted = useRef(true);
  const saveAfterPaste = useRef(false);
  const ownConfigured = state.config?.treg?.configured === true;

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    onConnection?.(state.config ? ownConfigured : null);
  }, [state.config, ownConfigured, onConnection]);

  const test = async () => {
    setBusy("test");
    setVerdict(null);
    try {
      const result = await api("/api/keys/test", { method: "POST", body: JSON.stringify({ provider: "treg" }) });
      if (mounted.current) setVerdict(tregVerdict(result));
    } catch (cause) {
      if (mounted.current) setVerdict(friendlyError(cause));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const save = async () => {
    const value = key.trim();
    if (busy || !value) return;
    if (!looksLikeKey(value)) return setError(t("keys.notAKey"));
    setBusy("save");
    setError(null);
    setVerdict(null);
    try {
      dispatch({ type: "configStatus", config: await saveCredential("treg", value, !ownConfigured) });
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
    if (busy) return;
    setBusy("remove");
    setError(null);
    setVerdict(null);
    try {
      dispatch({ type: "configStatus", config: await saveCredential("treg", "", false) });
    } catch (cause) {
      if (mounted.current) setError(friendlyError(cause));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  useEffect(() => {
    if (!saveAfterPaste.current) return;
    saveAfterPaste.current = false;
    void save();
  });

  return (
    <KitBody data-app-tile="x" data-x-state={ownConfigured ? "own" : "none"}>
      <KitText>{ownConfigured ? t("apps.x.own") : t("apps.x.addKey")}</KitText>
      {ownConfigured && <KitText>{t("apps.x.ownBilled")}</KitText>}
      {ownConfigured && (
        <KitActions>
          <KitButton variant="secondary" disabled={busy !== null} onClick={() => void test()}>{busy === "test" ? t("common.checking") : t("keys.test")}</KitButton>
          <KitButton variant="secondary" tone="danger" disabled={busy !== null} onClick={() => void remove()}>{t("apps.x.remove")}</KitButton>
        </KitActions>
      )}
      {!ownConfigured && (
        <form data-x-key-form className="ca-kit" style={{ alignSelf: "stretch" }} onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <KitText>{t("apps.x.addKeyHelp")}</KitText>
          <KitField label={t("keys.treg.label")} type="password" autoComplete="off" spellCheck={false} placeholder={t("keys.treg.placeholder")} value={key}
            disabled={busy === "save"} onChange={(event) => { setError(null); setKey(event.target.value); }} onPaste={() => { saveAfterPaste.current = true; }} />
          <KitActions>
            <KitButton type="submit" disabled={busy !== null || !key.trim()}>{busy === "save" ? t("connectApps.connecting") : t("common.save")}</KitButton>
            <a href={TREG_URL} target="_blank" rel="noopener noreferrer" className="ca-kit-link">{t("keys.treg.link")}</a>
          </KitActions>
        </form>
      )}
      {verdict && <KitStatus>{verdict}</KitStatus>}
      {error && <KitStatus tone="danger">{error}</KitStatus>}
    </KitBody>
  );
}
