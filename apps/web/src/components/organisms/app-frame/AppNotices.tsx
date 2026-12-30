import { useEffect, useState } from "react";
import { api, useStore } from "@/state/store";
import { cornerPopupWaits, firstChatQuiet } from "@/lib/corner-popup";
import { BRING_NOTICE, dismissNotice, GROK_MOVE_NOTICE, launchNotice, markLaunchNotice, nextNotice, type NoticeId, noticeSeen, ROUTINE_SLEEP_NOTICE, WHATS_NEW_NOTICE } from "@/lib/notices";
import { routineSleep, useRoutineWake } from "@/lib/routine-sleep";
import { useAllowanceNotice } from "@/state/server-data/usage-allowance";
import { useUpdateDigest } from "@/lib/update-digest";
import { useServerBehindHint } from "@/lib/server-behind";
import { useBringNotice } from "@/lib/bring-notice";
import { focusBringFind, knowsLine } from "@/lib/first-run-import";
import { useWelcomeOnScreen, type WelcomeViewer } from "@/lib/onboarding";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { RoutineSleepCard } from "@/components/organisms/routines/RoutineSleepCard";
import { NoticeCard, NotNowButton } from "@/components/molecules/NoticeCard";
import { Toast } from "@/components/molecules/Toasts";
import { Download } from "@/icons";
import { localDesktopPage } from "@/components/organisms/onboarding/WelcomeGate";
import { FirewallCard, useFirewallBlock } from "./FirewallNotice";

export function AppNotices({ quiet = false, viewer = null }: { quiet?: boolean; viewer?: WelcomeViewer | null }) {
  const { state, dispatch } = useStore();
  const local = localDesktopPage();
  const [closed, setClosed] = useState(false);
  const [keepAwake, setKeepAwake] = useState<"idle" | "saving" | "failed">("idle");
  const digest = useUpdateDigest();
  const allowance = useAllowanceNotice();
  const behind = useServerBehindHint();
  const bring = useBringNotice();
  const welcomeCovers = useWelcomeOnScreen();
  const firewall = useFirewallBlock(local && window.takoDesktop?.platform === "win32");
  const record = state.config?.onboarding;
  const waits = cornerPopupWaits(state, { quiet, viewer }) || welcomeCovers;
  const sleepOpen = local && !noticeSeen(record, ROUTINE_SLEEP_NOTICE);
  const routinesBridge = sleepOpen ? window.takoDesktop?.routines : undefined;
  const [wake] = useRoutineWake(routinesBridge);
  const runsHere = <T extends { botId: string }>(rows: readonly T[]) => rows.filter((row) => !state.bots.find((bot) => bot.id === row.botId)?.device);
  const sleep = sleepOpen && routinesBridge ? routineSleep(wake, runsHere(state.routines ?? []), runsHere(state.routineRuns ?? []), Date.now()) : null;
  const launch = launchNotice();
  const notice = waits || closed ? null
    : firstChatQuiet(state) ? null
    : routinesBridge || bring.fact !== false ? nextNotice({
    [GROK_MOVE_NOTICE]: false,
    [WHATS_NEW_NOTICE]: false,
    [BRING_NOTICE]: bring.fact,
    [ROUTINE_SLEEP_NOTICE]: sleep === undefined ? null : Boolean(sleep),
  }, launch) : null;

  useEffect(() => {
    if (notice) markLaunchNotice(notice);
  }, [notice]);

  const save = (id: NoticeId) => {
    const patch = dismissNotice(record, id);
    if (patch) void api("/api/config", { method: "PUT", body: JSON.stringify(patch) })
      .then(config => dispatch({ type: "configStatus", config })).catch(() => {});
  };
  const close = () => setClosed(true);
  if (firewall.blocked) return <FirewallCard onFix={firewall.fix} onDismiss={firewall.dismiss} />;
  if (!notice && digest && !waits) return <Toast kind="update" text={digest.line} onGone={digest.seen} />;
  if (!notice && allowance && !waits) {
    return <Toast kind="allowance" text={t(allowance.level === "over" ? "notices.allowance.over" : "notices.allowance.near")} tone={allowance.level === "over" ? "error" : undefined}
      onGone={allowance.seen} action={{ label: t("notices.allowance.see"), onPress: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }) }} />;
  }
  if (!notice && behind && !waits) return <Toast kind="server-behind" text={behind.text} onGone={behind.seen} action={behind.action && { label: behind.action.label, onPress: behind.action.onClick }} />;
  if (!notice) return null;

  if (notice === ROUTINE_SLEEP_NOTICE && sleep) {
    const done = () => { close(); save(ROUTINE_SLEEP_NOTICE); };
    return <RoutineSleepCard sleep={sleep} saving={keepAwake === "saving"} failed={keepAwake === "failed"}
      onKeepAwake={() => { setKeepAwake("saving"); void routinesBridge?.keepAwakePluggedIn(true).then(done, () => setKeepAwake("failed")); }}
      onDismiss={done} />;
  }
  if (notice === BRING_NOTICE && bring.find) {
    const find = bring.find;
    const done = () => { close(); save(BRING_NOTICE); };
    return <NoticeCard titleId="bring-notice-title" notice="bring" icon={Download} title={t("notices.bring.title", { app: find.app })} onDismiss={done}>
      <p className="mb-3 mt-1 text-pretty text-label text-ink-secondary">
        {`${knowsLine(find)} ${t("notices.bring.body")}`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button look="primary" data-bring-review="" onClick={() => { done(); focusBringFind(find.id); dispatch({ type: "toggleAppSettings", open: true, section: "import" }); }}>{t("notices.bring.review")}</Button>
        <NotNowButton onClick={done} />
      </div>
    </NoticeCard>;
  }
  return null;
}
