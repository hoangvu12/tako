import { useEffect, useState } from "react";
import { api, useStore } from "@/state/store";
import { cornerPopupWaits, firstChatQuiet } from "@/lib/corner-popup";
import { BRING_NOTICE, dismissNotice, GROK_MOVE_NOTICE, launchNotice, markLaunchNotice, nextNotice, noticeSeen, ROUTINE_SLEEP_NOTICE, TWO_PLACES_NOTICE, WHATS_NEW_NOTICE } from "@/lib/notices";
import { routineSleep, useRoutineWake } from "@/lib/routine-sleep";
import { useAllowanceNotice } from "@/lib/allowance-notice";
import { useTwoPlaces } from "@/lib/two-places";
import { useUpdateDigest } from "@/lib/update-digest";
import { useServerBehindHint } from "@/lib/server-behind";
import { useBringNotice } from "@/lib/bring-notice";
import { focusBringFind, knowsLine } from "@/lib/first-run-import";
import { useWelcomeOnScreen, type WelcomeViewer } from "@/lib/onboarding";
import { t } from "@/lib/i18n";
import { RoutineSleepCard } from "./RoutineSleepCard";
import { NoticeCard, NoticeToast, NotNowButton, PRIMARY_BUTTON } from "./NoticeCard";
import { Download } from "../icons";
import { localDesktopPage } from "./onboarding/WelcomeGate";
import { TwoPlacesCard } from "./TwoPlacesCard";
import { FirewallCard, useFirewallBlock } from "./FirewallNotice";

export function AppNotices({ quiet = false, viewer = null, now = Date.now }: { quiet?: boolean; viewer?: WelcomeViewer | null; now?: () => number }) {
  const { state, dispatch } = useStore();
  const remote = window.duskDesktop?.remoteClient?.active === true;
  const local = localDesktopPage();
  const [closed, setClosed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // only a server install (a Cloud home, a VPS) has a line: the desktop app's own server never updates itself
  const digest = useUpdateDigest();
  // the weekly allowance at 80% and at 100%: one quiet line each, never in a chat, the amounts left to Usage
  const allowance = useAllowanceNotice();
  // this app's page on an older server: what it hides, said once
  const behind = useServerBehindHint();
  // Bots in two places: this computer's page only, where main knows what lives here.
  const two = useTwoPlaces();
  const twoFact = !local || two.suggest === null ? false : two.suggest === undefined ? null : true;
  // other AI tools here with memory or skills never brought in: the import, offered once
  const bring = useBringNotice();
  const welcomeCovers = useWelcomeOnScreen();
  const firewall = useFirewallBlock(local && !remote && window.duskDesktop?.platform === "win32");
  const record = state.config?.onboarding;
  const waits = cornerPopupWaits(state, { quiet, idle: true, viewer, duringFirstChat: true }) || welcomeCovers;
  const sleepOpen = local && !remote && !noticeSeen(record, ROUTINE_SLEEP_NOTICE);
  const routinesBridge = sleepOpen && window.duskDesktop?.routines?.keepAwakePluggedIn ? window.duskDesktop.routines : undefined;
  const [wake] = useRoutineWake(routinesBridge);
  const runsHere = <T extends { botId: string }>(rows: readonly T[]) => rows.filter((row) => !state.bots.find((bot) => bot.id === row.botId)?.device);
  const sleep = sleepOpen && routinesBridge ? routineSleep(wake, runsHere(state.routines ?? []), runsHere(state.routineRuns ?? []), now()) : null;
  const launch = launchNotice();
  const notice = waits || closed ? null
    : firstChatQuiet(state) ? null
    : routinesBridge || twoFact !== false || bring.fact !== false ? nextNotice({
    [GROK_MOVE_NOTICE]: false,
    [WHATS_NEW_NOTICE]: false,
    [BRING_NOTICE]: bring.fact,
    [TWO_PLACES_NOTICE]: twoFact,
    [ROUTINE_SLEEP_NOTICE]: sleep === undefined ? null : Boolean(sleep),
  }, () => false, launch) : null;

  useEffect(() => {
    if (notice) markLaunchNotice(notice);
  }, [notice]);

  const save = (id: string) => {
    const patch = dismissNotice(record, id);
    if (patch) void api("/api/config", { method: "PUT", body: JSON.stringify(patch) })
      .then(config => dispatch({ type: "configStatus", config })).catch(() => {});
  };
  const close = () => setClosed(true);
  if (firewall.blocked) return <FirewallCard onFix={firewall.fix} onDismiss={firewall.dismiss} />;
  if (toast) return <NoticeToast text={toast} onDone={() => setToast(null)} />;
  if (!notice && digest && !waits) return <NoticeToast text={digest.line} onDone={digest.seen} />;
  if (!notice && allowance && !waits) {
    return <NoticeToast text={t(allowance.level === "over" ? "notices.allowance.over" : "notices.allowance.near")} tone={allowance.level === "over" ? "warning" : undefined}
      onDone={allowance.seen} action={{ label: t("notices.allowance.see"), onClick: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }) }} />;
  }
  if (!notice && behind && !waits) return <NoticeToast text={behind.text} onDone={behind.seen} action={behind.action} />;
  if (!notice) return null;

  if (notice === ROUTINE_SLEEP_NOTICE && sleep) {
    const done = () => { close(); save(ROUTINE_SLEEP_NOTICE); };
    return <RoutineSleepCard sleep={sleep}
      onKeepAwake={() => { done(); void routinesBridge?.keepAwakePluggedIn?.(true).catch(() => {}); }}
      onDismiss={done} />;
  }
  if (notice === BRING_NOTICE && bring.find) {
    const find = bring.find;
    const done = () => { close(); save(BRING_NOTICE); };
    return <NoticeCard titleId="bring-notice-title" notice="bring" icon={Download} title={t("notices.bring.title", { app: find.app })} onDismiss={done}>
      <p className="mb-3 mt-1 text-pretty text-[13px] text-ink-secondary">
        {`${knowsLine(find)} ${t("notices.bring.body")}`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-bring-review="" className={PRIMARY_BUTTON} onClick={() => { done(); focusBringFind(find.id); dispatch({ type: "toggleAppSettings", open: true, section: "import" }); }}>{t("notices.bring.review")}</button>
        <NotNowButton onClick={done} />
      </div>
    </NoticeCard>;
  }
  if (notice === TWO_PLACES_NOTICE && two.suggest) {
    const { key } = two.suggest;
    return <TwoPlacesCard key={key} suggest={two.suggest}
      onBring={() => two.accept(key).then(close)}
      onDismiss={() => { two.dismiss(key); close(); }} />;
  }
  return null;
}
