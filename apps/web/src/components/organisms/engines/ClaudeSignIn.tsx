import { useEffect, useRef, useState } from "react";
import { LogIn } from "@/icons";
import { api, useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { openExternalLink, openSignInPage } from "@/lib/app-links";
import { deviceFlowUnavailable, type DeviceSignInStatus } from "./DeviceSignIn";
import { friendlyError } from "@/lib/plain-error";
import { TextField } from "@/components/atoms/TextField";
import { Button, ButtonLink } from "@/components/atoms/Button";
import { Problem } from "@/components/molecules/Problem";

const SIGN_IN_HOSTS = ["claude.com", "claude.ai", "console.anthropic.com", "platform.claude.com"];

/**
 * Security: never turn arbitrary process output into a link; only Anthropic's own sign-in pages over https. The server
 * applies the same rule first.
 */
export function claudeSignInLink(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const trusted = SIGN_IN_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    return url.protocol === "https:" && trusted && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function ended(phase: "expired" | "failed", message?: string): DeviceSignInStatus {
  return { phase, flowId: null, authorizationUrl: null, expiresAt: null, ...(message ? { message } : {}) };
}

export function ClaudeSignIn({ instanceId, autoStart = false, onDone }: {
  instanceId: string;
  autoStart?: boolean;
  onDone?: (signedIn: boolean) => void;
}) {
  const { refreshInstances, refreshModels } = useStore();
  const [auth, setAuth] = useState<DeviceSignInStatus | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"start" | "finish" | "cancel" | null>(autoStart ? "start" : null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState(true);
  const started = useRef(false);
  const base = `/api/instances/${encodeURIComponent(instanceId)}/auth`;
  const link = claudeSignInLink(auth?.authorizationUrl);

  const succeeded = async () => {
    setAuth({ phase: "succeeded", flowId: null, authorizationUrl: null, expiresAt: null });
    setCode("");
    try { await refreshInstances({ onlyEngine: instanceId }); } catch {}
    try { await refreshModels(instanceId); } catch {}
    onDone?.(true);
  };

  useEffect(() => {
    if (auth?.phase !== "waiting" || !auth.expiresAt) return;
    const remaining = Date.parse(auth.expiresAt) - Date.now();
    if (!Number.isFinite(remaining)) return;
    const timer = window.setTimeout(() => setAuth(ended("expired")), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [auth]);

  const start = async () => {
    setBusy("start");
    setError(null);
    try {
      const { auth: next }: { auth: DeviceSignInStatus } = await api(`${base}/start`, { method: "POST" });
      setCode("");
      if (next.phase === "succeeded") return await succeeded();
      setAuth(next);
      const page = claudeSignInLink(next.authorizationUrl);
      setOpened(page ? await openSignInPage(page) : true);
    } catch (cause) {
      setError(friendlyError(cause, t("engineSetup.device.failed")));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    void start();
  }, [autoStart]);

  const finish = async () => {
    if (!auth?.flowId) return;
    setBusy("finish");
    setError(null);
    try {
      await api(`${base}/complete`, { method: "POST", body: JSON.stringify({ flowId: auth.flowId, code: code.trim() }) });
      await succeeded();
    } catch (cause) {
      const message = friendlyError(cause, t("engineSetup.device.failed"));
      if (deviceFlowUnavailable(cause)) {
        setAuth(ended("expired"));
        return;
      }
      const still = await api(`${base}/status?flowId=${encodeURIComponent(auth.flowId)}`)
        .then(({ auth: next }: { auth: DeviceSignInStatus }) => next.phase === "waiting")
        .catch(() => false);
      if (still) setError(message);
      else setAuth(ended("failed", message));
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    if (!auth?.flowId) return;
    setBusy("cancel");
    setError(null);
    try {
      await api(`${base}/cancel`, { method: "POST", body: JSON.stringify({ flowId: auth.flowId }) });
    } catch (cause) {
      if (!deviceFlowUnavailable(cause)) return setError(friendlyError(cause, t("engineSetup.device.failed")));
    } finally {
      setBusy(null);
    }
    setAuth(null);
    onDone?.(false);
  };

  if (auth?.phase === "succeeded") {
    return <p role="status" data-claude-sign-in className="mt-3 text-small text-success">{t("engineSetup.claude.connected")}</p>;
  }

  if (auth?.phase === "waiting" && !link) {
    return <Problem at="inline" className="mt-3">{t("engineSetup.claude.invalidChallenge")}</Problem>;
  }

  if (auth?.phase === "waiting" && link) {
    return (
      <form data-claude-sign-in className="mt-3 flex flex-col gap-3 rounded-xl bg-app p-3" onSubmit={(event) => { event.preventDefault(); void finish(); }}>
        <div className="space-y-1.5">
          <p className="text-small font-medium text-ink">{t(opened ? "accounts.claude.step1" : "accounts.claude.step1NotOpened")}</p>
          <ButtonLink size="row" opensOutside href={link} target="_blank" rel="noopener noreferrer" data-claude-open="" onClick={(event) => {
            setOpened(true);
            if (window.takoDesktop?.openExternal) { event.preventDefault(); void openExternalLink(link); }
          }}>
            {t("accounts.claude.openAgain")}
          </ButtonLink>
        </div>
        <div className="space-y-1.5">
          <label className="block text-small font-medium text-ink" htmlFor={`claude-code-${instanceId}`}>{t("accounts.claude.step2")}</label>
          <div className="flex gap-2">
            <TextField
              id={`claude-code-${instanceId}`}
              value={code}
              onValueChange={setCode}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              placeholder={t("accounts.claude.codePlaceholder")}
              className="flex-1"
            />
            <Button look="primary" busy={busy === "finish"} busyLabel={t("engineSetup.claude.finishing")} type="submit" disabled={busy !== null || code.trim().length < 8}>
              {t("accounts.claude.finish")}
            </Button>
          </div>
        </div>
        <Problem at="inline">{error}</Problem>
        <div className="flex items-center justify-between gap-3">
          <p className="text-note leading-relaxed text-ink-secondary">{t("accounts.claude.security")}</p>
          <Button look="quiet" busy={busy === "cancel"} disabled={busy !== null} onClick={() => void cancel()}>
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    );
  }

  const outcome = auth?.phase === "expired" ? t("engineSetup.device.expired")
    : auth?.phase === "failed" ? auth.message || t("engineSetup.device.failed") : null;
  return (
    <div className="mt-3 space-y-2" data-claude-sign-in>
      {outcome && <p role="status" className="text-small text-ink-secondary">{outcome}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button look="primary" icon={<LogIn />} busy={busy === "start"} busyLabel={t("engineSetup.claude.starting")}
          disabled={busy !== null}
          onClick={() => void start()}
        >
          {auth || error ? t("engineSetup.device.tryAgain") : t("engineSetup.claude.start")}
        </Button>
        {onDone && (auth || error) && busy === null && (
          <Button look="quiet" onClick={() => onDone(false)}>{t("common.cancel")}</Button>
        )}
      </div>
      <Problem at="inline">{error}</Problem>
    </div>
  );
}
