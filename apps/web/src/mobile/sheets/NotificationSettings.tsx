import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, CircleCheck, Smartphone } from "../../icons";
import { Toast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useFinishedNotifications } from "@/lib/notification-preferences";
import { chooseFinishedPushes, ensurePairedPhone, registerPushForConnection, sendTestPush, usePushDelivering, usePushPairing, type PushTestResult } from "../connection/push";
import { haptic } from "../haptics";
import { setLiveActivityEnabled, useLiveActivityEnabled } from "../live-activity-setting";
import { usePlatform, type CameraPermission as Permission, type MobilePlatform } from "../platform";
import { SettingsRow, SettingsSwitch } from "./SettingsRow";

const lastPermission = new WeakMap<MobilePlatform, Permission>();

export function NotificationSettings() {
  const platform = usePlatform();
  const liveActivity = useLiveActivityEnabled();
  const pairing = usePushPairing(platform);
  const delivering = usePushDelivering();
  const [permission, setPermission] = useState<Permission | null>(() => lastPermission.get(platform) ?? null);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollmentError, setEnrollmentError] = useState(false);
  const rememberPermission = useCallback((answer: Permission) => {
    lastPermission.set(platform, answer);
    setPermission(answer);
  }, [platform]);
  const finished = useFinishedNotifications();
  const [finishedFailed, setFinishedFailed] = useState(false);
  const [savingFinished, setSavingFinished] = useState(false);
  const [test, setTest] = useState<PushTestResult | "sending" | null>(null);
  const check = useCallback(() => {
    void platform.pushPermission?.().then((answer) => {
      const previous = lastPermission.get(platform);
      rememberPermission(answer);
      if (previous === "denied" && answer === "granted") void registerPushForConnection(platform);
    });
  }, [platform, rememberPermission]);
  useEffect(() => {
    check();
    return platform.onResume?.(check);
  }, [platform, check]);

  const allow = async () => {
    haptic("pick");
    setEnrolling(true);
    setEnrollmentError(false);
    try {
      if (permission === "denied") {
        if (!platform.openPushSettings) { setEnrollmentError(true); return; }
        await platform.openPushSettings();
        return;
      }
      if (!platform.requestPushPermission) { setEnrollmentError(true); return; }
      const answer = await platform.requestPushPermission();
      rememberPermission(answer);
      if (answer === "granted") await registerPushForConnection(platform);
      if (answer === "prompt") setEnrollmentError(true);
    } catch {
      setEnrollmentError(true);
    } finally {
      setEnrolling(false);
    }
  };
  const chooseFinished = async (on: boolean) => {
    haptic("toggle");
    setFinishedFailed(false);
    setSavingFinished(true);
    try {
      if (await chooseFinishedPushes(platform, on)) return;
      haptic("error");
      setFinishedFailed(true);
    } finally {
      setSavingFinished(false);
    }
  };
  const sendTest = async () => {
    haptic("pick");
    setTest("sending");
    setTest(await sendTestPush(platform));
  };

  if (pairing === "not-paired") return <NotPairedCard platform={platform} />;
  return <>
    {permission && permission !== "granted" && (
      <SettingsRow icon={<BellOff />} label={t("mobile.settings.allowNotifications")} detail={t(permission === "denied" ? "mobile.settings.allowNotificationsDenied" : "mobile.settings.allowNotificationsDetail")} onClick={enrolling ? undefined : () => { void allow(); }} />
    )}
    {enrollmentError && permission !== "granted" && <p role="alert" className="py-3 pl-14 pr-4 text-[14px] leading-5 text-danger">{t("mobile.settings.push.enrollmentFailed")}</p>}
    {permission === "granted" && pairing === "paired" && delivering === false && <PushCard mark={{ "data-push-undeliverable": "" }} title="mobile.settings.push.undeliverable.title" body="mobile.settings.push.undeliverable.body"
      label="mobile.settings.push.notPaired.again" onPress={() => registerPushForConnection(platform, { again: true })} />}
    {permission === "granted" && pairing === "paired" && delivering !== false && <>
      <SettingsSwitch icon={<CircleCheck />} label={t("settings.deviceNotifications.title")} checked={finished}
        detail={<span className="grid *:col-start-1 *:row-start-1">
          <span className={cn(finishedFailed && "invisible")}>{t("settings.deviceNotifications.hint")}</span>
          <span className={cn("text-danger", !finishedFailed && "invisible")}>{t("mobile.settings.finishedFailed")}</span>
        </span>}
        onChange={(on) => { if (!savingFinished) void chooseFinished(on); }} />
      {finishedFailed && <p role="alert" className="sr-only">{t("mobile.settings.finishedFailed")}</p>}
      <SettingsRow icon={<Bell />} label={t("mobile.settings.push.test")} value={(test === "sending" || test === "sent") && <span role="status">{t(`mobile.settings.push.test.${test}`)}</span>} onClick={test === "sending" ? undefined : () => { void sendTest(); }} chevron={false} />
      {test && test !== "sending" && test !== "sent" && <Toast tone="error" timeoutMs={10_000} text={t(`mobile.settings.push.test.${test}`)} onDone={() => setTest(null)} />}
    </>}
    {platform.turnActivity && (
      <SettingsSwitch icon={<Smartphone />} label={t("mobile.settings.liveActivity")} detail={t("mobile.settings.liveActivityDetail")} checked={liveActivity} onChange={(on) => { haptic("toggle"); setLiveActivityEnabled(on); }} />
    )}
  </>;
}

function NotPairedCard({ platform }: { platform: MobilePlatform }) {
  const [tried, setTried] = useState(false);
  return <PushCard mark={{ "data-push-not-paired": "" }} title="mobile.settings.push.notPaired.title" body={tried ? "mobile.settings.push.notPaired.refused" : "mobile.settings.push.notPaired.body"}
    label={tried ? "mobile.settings.push.notPaired.again" : "mobile.settings.push.notPaired.pair"} onPress={async () => {
      if (await ensurePairedPhone(platform, { again: true })) await registerPushForConnection(platform, { prompt: true });
      else setTried(true);
    }} />;
}

function PushCard({ mark, title, body, label, onPress }: { mark: Record<`data-${string}`, string>; title: LocaleKey; body: LocaleKey; label: LocaleKey; onPress: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const press = async () => {
    haptic("pick");
    setBusy(true);
    try { await onPress(); } finally { setBusy(false); }
  };
  return (
    <div {...mark} className="flex items-start gap-4 px-4 py-3">
      <BellOff aria-hidden className="mx-0.5 mt-px size-5 shrink-0 text-ink-secondary" />
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-medium leading-[22px] text-ink">{t(title)}</p>
        <p aria-live="polite" className="text-[14px] leading-5 text-ink-secondary">{t(body)}</p>
        <button type="button" disabled={busy} onClick={() => { void press(); }} className="mobile-press mt-2.5 rounded-full bg-ink px-3.5 py-1.5 text-[15px] font-semibold text-app disabled:opacity-60">
          {t(label)}
        </button>
      </div>
    </div>
  );
}
