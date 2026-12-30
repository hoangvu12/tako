import { useEffect, useRef, useState } from "react";
import { Download, LogIn } from "@/icons";
import { type InstanceInfo, useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { downloadMegabytes } from "@/lib/download-size";
import { useAiAppActions } from "@/state/server-data/ai-apps";
import { installFailedText, installReasonOf } from "@/lib/install-failure";
import { TextField } from "@/components/atoms/TextField";
import { Button } from "@/components/atoms/Button";
import { CopyButton } from "@/components/molecules/CopyButton";
import { Problem } from "@/components/molecules/Problem";
import { openExternalLink } from "@/lib/app-links";
import { friendlyError } from "@/lib/plain-error";
import { signInIsOver } from "@/components/organisms/onboarding/connect-requests";

export function ManagedEngineSetup({ instance, signInOnly, autoStart = false, onAutoStart }: {
  instance: InstanceInfo;
  signInOnly: boolean;
  autoStart?: boolean;
  onAutoStart?: () => void;
}) {
  const actions = useAiAppActions();
  const { refreshInstances, refreshModels } = useStore();
  const [busy, setBusy] = useState<"install" | "signin" | "complete" | "cancel" | null>(null);
  const [error, setError] = useState<{ from: "install" | "signin" | "complete" | "cancel"; text: string } | null>(null);
  const [flow, setFlow] = useState<{ flowId: string; authorizationUrl: string } | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const autoStarted = useRef(false);
  const managed = instance.install?.managed;

  useEffect(() => {
    if (!flow || instance.snapshot.authenticated) return;
    const timer = window.setInterval(() => void refreshInstances({ onlyEngine: instance.instanceId }), 2_000);
    return () => window.clearInterval(timer);
  }, [flow, instance.instanceId, instance.snapshot.authenticated, refreshInstances]);

  const run = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try { await action(); }
    catch (cause) { setError({ from: kind, text: kind === "install" ? installFailedText(installReasonOf(cause), instance.displayName) : friendlyError(cause) }); }
    finally { setBusy(null); }
  };

  const install = () => run("install", async () => {
    try {
      await actions.install(instance.instanceId);
    } finally {
      await refreshInstances({ onlyEngine: instance.instanceId }).catch(() => {});
    }
  });

  const signIn = () => run("signin", async () => {
    const { auth } = await actions.startSignIn(instance.instanceId)
      .catch(async (cause: unknown) => { await refreshInstances({ onlyEngine: instance.instanceId }).catch(() => {}); throw cause; });
    if (auth.phase === "succeeded") {
      await refreshInstances({ onlyEngine: instance.instanceId });
      await refreshModels(instance.instanceId);
      return;
    }
    if (!auth.flowId || !auth.authorizationUrl) throw new Error(t("engineSetup.googleNoLink"));
    if (flow?.flowId !== auth.flowId) setCallbackUrl("");
    setFlow({ flowId: auth.flowId, authorizationUrl: auth.authorizationUrl });
  });

  const openInBrowser = () => {
    if (!flow) return;
    setError(null);
    void openExternalLink(flow.authorizationUrl).catch(() => setError({ from: "signin", text: t("engineSetup.openFailed") }));
  };

  const cancel = () => run("cancel", async () => {
    if (!flow) return;
    await actions.cancelSignIn(instance.instanceId, flow.flowId).catch((cause: unknown) => { if (!signInIsOver(cause)) throw cause; });
    setFlow(null);
    setCallbackUrl("");
  });

  useEffect(() => {
    if (!autoStart || !signInOnly || autoStarted.current) return;
    autoStarted.current = true;
    onAutoStart?.();
    void signIn();
  }, [autoStart, signInOnly]);

  const complete = () => run("complete", async () => {
    if (!flow) return;
    await actions.completeSignIn(instance.instanceId, flow.flowId, callbackUrl).catch((cause: unknown) => {
      const status = (cause as { status?: number }).status;
      if (status !== 400 && status !== 409) { setFlow(null); setCallbackUrl(""); }
      throw cause;
    });
    setCallbackUrl("");
    setFlow(null);
    await refreshInstances({ onlyEngine: instance.instanceId });
    await refreshModels(instance.instanceId);
  });

  if (!signInOnly) {
    if (!managed) return null;
    return (
      <div className="mt-3 min-w-0">
        <Button look="primary" icon={<Download />} busy={busy === "install"} busyLabel={t("engineSetup.installing")}
          disabled={busy !== null}
          onClick={() => void install()} className="w-full">
          {managed.label}
        </Button>
        <p className="mt-1.5 text-center text-note text-ink-tertiary">
          {t("engineSetup.downloadNote", { mb: downloadMegabytes(managed.downloadBytes) })}
        </p>
        <Problem at="inline" className="mt-2 wrap-anywhere">{error?.from === "install" && error.text}</Problem>
      </div>
    );
  }

  return (
    <div className="mt-3 min-w-0 space-y-2">
      {!flow ? (
        <Button look="primary" icon={<LogIn />} busy={busy === "signin"} busyLabel={t("engineSetup.startingGoogle")}
          disabled={busy !== null}
          onClick={() => void signIn()} className="w-full">
          {t("engineSetup.signInGoogle")}
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-2" data-antigravity-link-actions="">
          <Button look="primary" opensOutside
            disabled={busy !== null}
            data-antigravity-open=""
            onClick={openInBrowser} className="min-w-0 flex-1">
            {t("engineSetup.openInBrowser")}
          </Button>
          <CopyButton text={flow.authorizationUrl} disabled={busy !== null} data-antigravity-copy-link="">{t("engineSetup.copyLink")}</CopyButton>
        </div>
      )}
      {busy === "signin" && <p role="status" className="text-small text-ink-secondary">{t("engineSetup.antigravityStarting")}</p>}
      {flow && (
        <form
          className="rounded-lg border border-transparent bg-app px-2.5 py-2 text-small text-ink-secondary"
          onSubmit={(event) => { event.preventDefault(); if (callbackUrl.trim() && busy === null) void complete(); }}
        >
          <p className="leading-relaxed">{t("engineSetup.googlePasteHint")}</p>
          <TextField
            value={callbackUrl}
            onValueChange={setCallbackUrl}
            aria-label={t("onboarding.meet.paste", { name: "Google" })}
            placeholder={t("onboarding.meet.paste", { name: "Google" })}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            className="mt-2"
          />
          <div className="mt-2 flex items-center gap-2">
            <Button size="row" busy={busy === "complete"} busyLabel={t("engineSetup.sending")}
              type="submit"
              disabled={!callbackUrl.trim() || busy !== null} className="flex-1">
              {t("onboarding.meet.pasteSubmit")}
            </Button>
            <Button size="row" look="quiet" busy={busy === "cancel"}
              disabled={busy !== null}
              data-antigravity-cancel=""
              onClick={() => void cancel()}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      )}
      <Problem at="inline" className="wrap-anywhere">{error?.text}</Problem>
    </div>
  );
}
