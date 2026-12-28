import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, CircleCheck } from "../../icons";
import { Button } from "@/components/atoms/Button";
import { say, takeToastBack } from "@/components/molecules/Toasts";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useFinishedNotifications } from "@/lib/notification-preferences";
import { chooseFinishedPushes, ensurePairedPhone, registerPushForConnection, sendTestPush, usePushDelivering, usePushPairing } from "../connection/push";
import { haptic } from "../haptics";
import { usePlatform, type CameraPermission as Permission, type MobilePlatform } from "../platform";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { NavRow, NoteRow, rowCls, rowHintCls, RowIcon, rowTitleCls } from "@/components/molecules/Row";

const TEST_MESSAGE = "push-test";

const lastPermission = new WeakMap<MobilePlatform, Permission>();

export function NotificationSettings() {
  const platform = usePlatform();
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
  const [test, setTest] = useState<"sending" | "sent" | null>(null);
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
    takeToastBack(TEST_MESSAGE);
    setTest("sending");
    const result = await sendTestPush(platform);
    setTest(result === "sent" ? "sent" : null);
    if (result !== "sent") say(t(`mobile.settings.push.test.${result}`), { kind: TEST_MESSAGE, tone: "error", ms: 10_000 });
  };

  if (pairing === "not-paired") return <NotPairedCard platform={platform} />;
  return <>
    {permission && permission !== "granted" && (
      <NavRow icon={BellOff} title={t("mobile.settings.allowNotifications")} hint={t(permission === "denied" ? "mobile.settings.allowNotificationsDenied" : "mobile.settings.allowNotificationsDetail")} onClick={() => { if (!enrolling) void allow(); }} />
    )}
    {enrollmentError && permission !== "granted" && <NoteRow tone="danger">{t("mobile.settings.push.enrollmentFailed")}</NoteRow>}
    {permission === "granted" && pairing === "paired" && delivering === false && <PushCard mark={{ "data-push-undeliverable": "" }} title="mobile.settings.push.undeliverable.title" body="mobile.settings.push.undeliverable.body"
      label="mobile.settings.push.notPaired.again" onPress={() => registerPushForConnection(platform, { again: true })} />}
    {permission === "granted" && pairing === "paired" && delivering !== false && <>
      <SwitchRow wholeRow icon={CircleCheck} title={t("settings.deviceNotifications.title")} checked={finished}
        hint={<span className="grid *:col-start-1 *:row-start-1">
          <span className={cn(finishedFailed && "invisible")}>{t("settings.deviceNotifications.hint")}</span>
          <span className={cn("text-danger", !finishedFailed && "invisible")}>{t("mobile.settings.finishedFailed")}</span>
        </span>}
        onChange={(on) => { if (!savingFinished) void chooseFinished(on); }} />
      {finishedFailed && <p role="alert" className="sr-only">{t("mobile.settings.finishedFailed")}</p>}
      <NavRow icon={Bell} title={t("mobile.settings.push.test")} value={test && <span role="status">{t(`mobile.settings.push.test.${test}`)}</span>} onClick={() => { if (test !== "sending") void sendTest(); }} drill={false} />
    </>}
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
    <div {...mark} className={cn(rowCls, "items-start")}>
      <RowIcon icon={BellOff} />
      <div className="min-w-0 flex-1">
        <p className={rowTitleCls}>{t(title)}</p>
        <p aria-live="polite" className={rowHintCls}>{t(body)}</p>
        <Button size="row" look="primary" busy={busy} onClick={() => { void press(); }} className="mt-2.5">
          {t(label)}
        </Button>
      </div>
    </div>
  );
}
