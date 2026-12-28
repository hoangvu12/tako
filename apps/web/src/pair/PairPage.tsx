import { useEffect, useState } from "react";
import { Button } from "../components/atoms/Button";
import { TextField } from "../components/atoms/TextField";
import { TextLink } from "../components/atoms/TextButton";
import { Problem } from "../components/molecules/Problem";
import { DesktopWorkspaceSwitcher } from "../components/organisms/sidebar/DesktopWorkspaceSwitcher";
import { productName } from "../lib/brand";

import {
  defaultDeviceLabel,
  isConnected,
  newAttemptId,
  pairWithCode,
  readSessionState,
  reasonWorthShowing,
  type EnvironmentDescriptor,
  type SessionState,
} from "../lib/session";
import { pairedDestination } from "../lib/phone-pairing";

const fieldLabel = "mb-1 mt-4 block text-label text-ink-secondary";

/** Only the desktop app pairs from a link at once; a browser asks, so a sent link cannot sign it in unseen. */
export function pairsAutomatically(initialCode: string | null, desktop = typeof window !== "undefined" && Boolean(window.takoDesktop?.workspaces)): boolean {
  return Boolean(initialCode) && desktop;
}

const PAIR_INTRO = "Enter the pairing code shown on the server. Codes work once and expire after five minutes.";

/** An iPhone tab, not the Home Screen copy: that copy keeps its own sign-in, so a code used here does not carry over. */
export function inIphoneTab(nav: { userAgent: string; standalone?: boolean } | undefined = typeof navigator === "undefined" ? undefined : navigator as Navigator & { standalone?: boolean }): boolean {
  return Boolean(nav && /iPhone|iPad|iPod/.test(nav.userAgent) && nav.standalone === false);
}

export const IPHONE_HOME_SCREEN_HINT = "To use this page from your Home Screen, add it first (Share, then Add to Home Screen), open it from there and enter the code. The Home Screen copy keeps its own sign-in, so a code used in this tab won't carry over.";

export function pairTitle(environment: EnvironmentDescriptor | null): string {
  return `Connect to ${environment?.label ?? `this ${productName()}`}`;
}

export const PAIRING_CODE_NEEDED = "Enter the 12-character pairing code. Get one from Settings → Computer → Advanced → Use in a browser on the computer the server runs on.";

export function pairingCodeComplete(code: string): boolean {
  return code.replace(/[^a-z0-9]/gi, "").length >= 12;
}

export function PairPage({ initialCode, reason }: { initialCode: string | null; reason?: string }) {
  const [code, setCode] = useState(initialCode ?? "");
  const [label, setLabel] = useState(defaultDeviceLabel());
  const [environment, setEnvironment] = useState<EnvironmentDescriptor | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState(() => newAttemptId());
  const [opening, setOpening] = useState(() => pairsAutomatically(initialCode));

  useEffect(() => {
    if (!opening || !initialCode) return;
    let active = true;
    void pairWithCode({ code: initialCode, label, attemptId }).then((result) => {
      if (!active) return;
      if (result.ok) { location.replace(pairedDestination(location.search)); return; }
      setOpening(false);
      setError(result.error);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    void fetch("/.well-known/tako/environment")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: EnvironmentDescriptor | null) => setEnvironment(d))
      .catch(() => setEnvironment(null));
    void readSessionState().then(setSession);
  }, []);

  const connected = !initialCode && isConnected(session);

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!pairingCodeComplete(code)) {
      setError(PAIRING_CODE_NEEDED);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await pairWithCode({ code, label, attemptId });
    setBusy(false);
    if (result.ok) {
      location.replace(pairedDestination(location.search));
      return;
    }
    setError(result.error);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-app px-6 text-ink">
      <div className="absolute left-3 top-12 max-w-[280px]"><DesktopWorkspaceSwitcher /></div>
      <div className="w-full max-w-[420px]">
        {opening ? (
          <p role="status" className="text-heading font-semibold">{`Connecting to ${environment?.label ?? `this ${productName()}`}…`}</p>
        ) : <>
        <h1 className="text-heading font-semibold">{pairTitle(environment)}</h1>
        <p className="mt-1.5 text-body leading-relaxed text-ink-secondary">
          {environment ? `Version ${environment.version} on ${environment.platform}. ` : ""}
          {PAIR_INTRO}
        </p>
        {inIphoneTab() && !connected ? <p data-pair-home-screen="" className="mt-3 text-label leading-relaxed text-ink-secondary">{IPHONE_HOME_SCREEN_HINT}</p> : null}
        {reasonWorthShowing(reason) && !connected ? <p className="mt-3 text-label text-ink-secondary">{reasonWorthShowing(reason)}</p> : null}
        </>}
        {opening ? null : connected ? (
          <p className="mt-4 text-body">
            This browser is already connected.{" "}
            <TextLink href="/">Open the app</TextLink>
          </p>
        ) : (
          <form onSubmit={submitCode}>
            <label className={fieldLabel} htmlFor="pair-code">
              Pairing code
            </label>
            <TextField
              id="pair-code"
              size="card"
              value={code}
              onValueChange={(next) => {
                setCode(next);
                setAttemptId(newAttemptId());
              }}
              placeholder="XXXX-XXXX-XXXX"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <label className={fieldLabel} htmlFor="pair-label">
              This device
            </label>
            <TextField id="pair-label" size="card" value={label} onValueChange={setLabel} maxLength={80} />
            <Problem at="inline" className="mt-3">{error}</Problem>
            <Button type="submit" look="primary" size="card" busy={busy} busyLabel="Connecting…" className="mt-5 w-full">Connect</Button>
          </form>
        )}
      </div>
    </main>
  );
}
