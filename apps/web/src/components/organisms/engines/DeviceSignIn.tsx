import { useEffect, useRef, useState } from "react";
import { Check, Copy, LogIn, X } from "@/icons";
import { api, ApiError, useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { openExternalLink, openSignInPage } from "@/lib/app-links";
import { useCopyFeedback } from "@/lib/copy-text";
import type { LocaleKey } from "@/locales";
import { deviceSignInLink, isDeviceSignInCode, type DeviceSignInProvider } from "../../../../../../packages/shared/device-sign-in";
import { Spinner } from "@/components/atoms/Spinner";
import { IconButton } from "@/components/atoms/IconButton";
import { Button, ButtonLink } from "@/components/atoms/Button";
import { CodexMark } from "@/components/atoms/icons/ProviderIcons";
import { friendlyError } from "@/lib/plain-error";

export interface DeviceSignInStatus {
  phase: "waiting" | "succeeded" | "failed" | "expired" | "cancelled";
  flowId: string | null;
  authorizationUrl: string | null;
  userCode?: string;
  expiresAt: string | null;
  message?: string;
  loopback?: { authorizationUrl: string; port: number; path: string };
}

import { chatgptPlanLink, loopbackOf, signInProvider } from "@/components/organisms/onboarding/connect-flow";

export { chatgptPlanLink };
export const deviceSignInProvider = signInProvider;

export const DEVICE_SIGN_IN_COPY: Record<DeviceSignInProvider, Record<"description" | "start" | "enterCode" | "open" | "security" | "connected" | "connectedAccount" | "failed" | "invalidChallenge", LocaleKey>> = {
  codex: {
    description: "engineSetup.device.description",
    start: "engineSetup.device.start",
    enterCode: "engineSetup.device.enterCode",
    open: "engineSetup.device.openChatGPT",
    security: "engineSetup.device.security",
    connected: "engineSetup.device.connected",
    connectedAccount: "engineSetup.device.connectedAccount",
    failed: "engineSetup.device.failed",
    invalidChallenge: "engineSetup.device.invalidChallenge",
  },
  grok: {
    description: "engineSetup.grok.description",
    start: "engineSetup.grok.start",
    enterCode: "engineSetup.grok.enterCode",
    open: "engineSetup.grok.open",
    security: "engineSetup.grok.security",
    connected: "engineSetup.grok.connected",
    connectedAccount: "engineSetup.grok.connectedAccount",
    failed: "engineSetup.grok.failed",
    invalidChallenge: "engineSetup.grok.invalidChallenge",
  },
  copilot: {
    description: "engineSetup.copilot.description",
    start: "engineSetup.copilot.start",
    enterCode: "engineSetup.copilot.enterCode",
    open: "engineSetup.copilot.open",
    security: "engineSetup.copilot.security",
    connected: "engineSetup.copilot.connected",
    connectedAccount: "engineSetup.copilot.connectedAccount",
    failed: "engineSetup.copilot.failed",
    invalidChallenge: "engineSetup.copilot.invalidChallenge",
  },
  cursor: {
    description: "engineSetup.cursor.description",
    start: "engineSetup.cursor.start",
    enterCode: "engineSetup.cursor.enterCode",
    open: "engineSetup.cursor.open",
    security: "engineSetup.cursor.security",
    connected: "engineSetup.cursor.connected",
    connectedAccount: "engineSetup.cursor.connectedAccount",
    failed: "engineSetup.cursor.failed",
    invalidChallenge: "engineSetup.cursor.invalidChallenge",
  },
  kimi: {
    description: "engineSetup.kimi.description",
    start: "engineSetup.kimi.start",
    enterCode: "engineSetup.kimi.enterCode",
    open: "engineSetup.kimi.open",
    security: "engineSetup.kimi.security",
    connected: "engineSetup.kimi.connected",
    connectedAccount: "engineSetup.kimi.connectedAccount",
    failed: "engineSetup.kimi.failed",
    invalidChallenge: "engineSetup.kimi.invalidChallenge",
  },
};

export function deviceFlowUnavailable(cause: unknown): boolean {
  return cause instanceof ApiError && [401, 403, 404, 410].includes(cause.status);
}

type StartCall = (path: string, init: { method: "POST"; body?: string }) => Promise<{ auth: DeviceSignInStatus; sameMachine?: boolean }>;

export async function startDeviceSignIn(call: StartCall, base: string): Promise<DeviceSignInStatus> {
  const device = async () => (await call(`${base}/start`, { method: "POST" })).auth;
  let answer: Awaited<ReturnType<StartCall>>;
  try {
    answer = await call(`${base}/start`, { method: "POST", body: JSON.stringify({ browser: true }) });
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 403) throw cause;
    return device();
  }
  const { auth } = answer;
  const comesBackToAnotherMachine = Boolean(auth.loopback) && answer.sameMachine !== true;
  if (auth.phase !== "waiting" || !comesBackToAnotherMachine) return auth;
  if (auth.flowId) await call(`${base}/cancel`, { method: "POST", body: JSON.stringify({ flowId: auth.flowId }) }).catch(() => {});
  return device();
}

function loopbackLink(auth: DeviceSignInStatus): string | null {
  return auth.loopback ? loopbackOf(auth.loopback.authorizationUrl)?.authorizationUrl ?? null : null;
}

function endedFlow(phase: "expired" | "failed", browserPkce = false): DeviceSignInStatus {
  return { phase, flowId: null, authorizationUrl: null, expiresAt: null, ...(phase === "failed" ? { message: t(browserPkce ? "engineSetup.chatgpt.flowEnded" : "engineSetup.device.flowEnded") } : {}) };
}

const CODEX_MARK = <CodexMark className="fill-current" />;

/** Security: never turn arbitrary process output into a sign-in link; the server validates this address too. */
export function DeviceSignInProgress({ auth, browserPkce = false, provider = "codex", opened = true, onOpen }: { auth: DeviceSignInStatus; browserPkce?: boolean; provider?: DeviceSignInProvider;
  opened?: boolean; onOpen?: () => void }) {
  const { state: codeCopy, copy: copyCode } = useCopyFeedback(auth.userCode ?? "");
  const copy = DEVICE_SIGN_IN_COPY[provider];
  const viaBrowser = !browserPkce ? loopbackLink(auth) : null;
  const link = browserPkce ? chatgptPlanLink(auth.authorizationUrl) : viaBrowser ?? deviceSignInLink(provider, auth.authorizationUrl, auth.userCode);
  const copyLabel = t(codeCopy === "failed" ? "common.copyFailed" : "engineSetup.device.copyCode");

  if (auth.phase !== "waiting") {
    const label = auth.phase === "succeeded" ? t(copy.connected)
      : auth.phase === "cancelled" ? t(browserPkce ? "engineSetup.chatgpt.cancelled" : "engineSetup.device.cancelled")
      : auth.phase === "expired" ? t(browserPkce ? "engineSetup.chatgpt.expired" : "engineSetup.device.expired")
      : auth.message || t(browserPkce ? "engineSetup.chatgpt.failed" : copy.failed);
    return <p role="status" className={auth.phase === "succeeded" ? "text-small text-success" : "text-small text-ink-secondary"}>{label}</p>;
  }

  if (!link || (!browserPkce && !viaBrowser && !isDeviceSignInCode(provider, auth.userCode))) {
    return <p role="alert" className="text-[12px] text-danger">{t(browserPkce ? "engineSetup.chatgpt.invalidChallenge" : copy.invalidChallenge)}</p>;
  }

  return (
    <div className="space-y-2 rounded-lg border border-transparent bg-app p-3">
      {!browserPkce && !viaBrowser && <><p className="text-[12px] text-ink-secondary">{t(copy.enterCode)}</p>
      <div className="flex items-center justify-between gap-2 rounded-lg bg-inset px-3 py-2">
        <code className="select-all font-mono text-lg font-semibold tracking-widest text-ink">{auth.userCode}</code>
        <IconButton
          label={copyLabel}
          onClick={copyCode}
        >
          {codeCopy === "copied" ? <Check size={15} className="text-success" /> : codeCopy === "failed" ? <X size={15} className="text-danger" /> : <Copy size={15} />}
        </IconButton>
      </div></>}
      <ButtonLink look="primary" icon={browserPkce ? CODEX_MARK : undefined} opensOutside={!browserPkce} href={link} target="_blank" rel="noopener noreferrer" data-device-open="" onClick={(event) => {
        onOpen?.();
        if (window.takoDesktop?.openExternal) { event.preventDefault(); void openExternalLink(link); }
      }} className="w-full">
        {t(browserPkce ? "engineSetup.chatgpt.start" : copy.open)}
      </ButtonLink>
      <p role="status" className="flex items-center gap-1.5 text-[12px] text-ink-secondary">
        <Spinner size="note" /> {t(opened ? "engineSetup.device.waiting" : "engineSetup.device.notOpened")}
      </p>
      {auth.expiresAt && Number.isFinite(Date.parse(auth.expiresAt)) && (
        <p className="text-[11px] text-ink-secondary">{t(browserPkce ? "engineSetup.chatgpt.expires" : "engineSetup.device.expires", { time: new Date(auth.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}</p>
      )}
      <p className="text-[11px] leading-relaxed text-ink-secondary">{t(browserPkce ? "engineSetup.chatgpt.security" : copy.security)}</p>
    </div>
  );
}

export function DeviceSignIn({ instanceId, browserPkce = false, provider = "codex", autoStart = false, onDone }: {
  instanceId: string;
  browserPkce?: boolean;
  provider?: DeviceSignInProvider;
  autoStart?: boolean;
  onDone?: (signedIn: boolean) => void;
}) {
  const { refreshInstances, refreshModels } = useStore();
  const [auth, setAuth] = useState<DeviceSignInStatus | null>(null);
  const [busy, setBusy] = useState(autoStart);
  const [opened, setOpened] = useState(true);
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/instances/${encodeURIComponent(instanceId)}/auth`;
  const copy = DEVICE_SIGN_IN_COPY[provider];
  const failed = t(browserPkce ? "engineSetup.chatgpt.failed" : copy.failed);

  const refreshAfterSuccess = async () => {
    try { await refreshInstances({ onlyEngine: instanceId }); } catch {}
    try { await refreshModels(instanceId); } catch {}
    onDone?.(true);
  };

  useEffect(() => {
    if (busy || auth?.phase !== "waiting" || !auth.flowId) return;
    const controller = new AbortController();
    const remaining = auth.expiresAt ? Date.parse(auth.expiresAt) - Date.now() : Number.NaN;
    const expiryTimer = Number.isFinite(remaining)
      ? window.setTimeout(() => { controller.abort(); setAuth(endedFlow("expired")); setError(null); }, Math.max(0, remaining))
      : null;
    const timer = window.setTimeout(() => {
      void api(`${base}/status?flowId=${encodeURIComponent(auth.flowId!)}`, { signal: controller.signal })
        .then(async ({ auth: next }: { auth: DeviceSignInStatus }) => {
          if (controller.signal.aborted) return;
          setAuth(next);
          setError(null);
          if (next.phase === "succeeded") await refreshAfterSuccess();
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          if (deviceFlowUnavailable(cause)) {
            setAuth(endedFlow("failed", browserPkce));
            setError(null);
            return;
          }
          setError(friendlyError(cause, failed));
          setAuth({ ...auth });
        });
    }, 2000);
    return () => {
      window.clearTimeout(timer);
      if (expiryTimer !== null) window.clearTimeout(expiryTimer);
      controller.abort();
    };
  }, [auth, base, browserPkce, busy, failed, instanceId, refreshInstances, refreshModels, onDone]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const next: DeviceSignInStatus = browserPkce || provider !== "codex" ? (await api(`${base}/start`, { method: "POST" })).auth : await startDeviceSignIn(api, base);
      setAuth(next);
      setOpened(true);
      if (next.phase === "succeeded") await refreshAfterSuccess();
      else if (next.phase === "waiting") {
        const link = browserPkce ? chatgptPlanLink(next.authorizationUrl) : loopbackLink(next);
        if (link) setOpened(await openSignInPage(link));
      }
    } catch (cause) {
      setError(friendlyError(cause, failed));
    } finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!auth?.flowId) return;
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/cancel`, { method: "POST", body: JSON.stringify({ flowId: auth.flowId }) });
      setAuth({ phase: "cancelled", flowId: null, authorizationUrl: null, expiresAt: null });
      onDone?.(false);
    } catch (cause) {
      if (deviceFlowUnavailable(cause)) setAuth(endedFlow("failed", browserPkce));
      else setError(friendlyError(cause, failed));
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    void start();
  }, [autoStart]);

  return (
    <div className="mt-3 space-y-2" data-device-sign-in={provider} data-chatgpt-plan-sign-in={browserPkce || undefined}>
      {auth && <DeviceSignInProgress auth={auth} browserPkce={browserPkce} provider={provider} opened={opened} onOpen={() => setOpened(true)} />}
      {auth?.phase === "waiting" ? (
        <Button busy={busy} busyLabel={t("engineSetup.device.cancelling")} onClick={() => void cancel()} className="w-full">
          {t("engineSetup.device.cancel")}
        </Button>
      ) : auth?.phase !== "succeeded" && (
        <Button look="primary" icon={browserPkce ? CODEX_MARK : <LogIn />} busy={busy} busyLabel={t(browserPkce ? "engineSetup.chatgpt.starting" : "engineSetup.device.starting")} onClick={() => void start()} className="w-full">
          {auth || error ? t("engineSetup.device.tryAgain") : t(browserPkce ? "engineSetup.chatgpt.start" : copy.start)}
        </Button>
      )}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      {!browserPkce && provider === "codex" && <p className="text-[11px] leading-relaxed text-ink-secondary">{t("engineSetup.device.enableHint")}</p>}
    </div>
  );
}
