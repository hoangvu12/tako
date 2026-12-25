import { useCallback, useEffect, useRef, useState } from "react";
import { BotAvatar } from "@/components/Avatar";
import { MissingDevicesLine } from "@/components/MissingDevicesLine";
import { OffWhen } from "@/components/OfflineDevice";
import { cancelFollowUp as cancel, EVERY_BOT, followUpWhen, useBotFollowUps, type FollowUp } from "@/lib/bot-follow-ups";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { systemDialogs } from "@/lib/system-dialog";
import { friendlyError } from "@/lib/plain-error";
import { routineNextLabel } from "@/lib/routine-display";
import { upperFirst } from "@/lib/lower-first";
import { scheduleLabel } from "@/lib/schedule-label";
import type { Routine, RoutinesAnswer } from "@/lib/routines";
import { api, useStore } from "@/state/store";
import { Sheet } from "../Sheet";
import { FollowUpPage } from "../FollowUpPage";
import { RoutinePage } from "../RoutinePage";
import { haptic } from "../haptics";
import { SettingsSwitch } from "./SettingsRow";
import { SwipeRow } from "./SwipeRow";
import { EmptyState } from "../Illustration";
import type { SheetPageProps } from "./registry";

export function RoutinesSheet({ sheet, open, onClose, onOpenChat }: SheetPageProps<"routines">) {
  const { state, dispatch } = useStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openWaitId, setOpenWaitId] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string[]>([]);
  const pending = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestVersion = useRef(0);
  const bot = state.bots.find((entry) => entry.id === sheet.botId);
  const routines = state.routines.filter((routine) => !sheet.botId || routine.botId === sheet.botId);
  const { followUps, missing: missingFollowUps, failed: followUpsFailed, retry: readFollowUps } = useBotFollowUps(sheet.botId ?? EVERY_BOT, state.routineRuns);
  const offline = state.bots.flatMap((entry) => (entry.deviceOffline && entry.device ? [entry.device] : []));
  const unread = [...new Map([...state.routinesMissing, ...missingFollowUps, ...offline].map((device) => [device.id, device])).values()];
  const missing = sheet.botId ? unread.filter((device) => device.id === bot?.device?.id) : unread;
  const cancelFollowUp = async (item: FollowUp) => {
    if (pending.current.has(item.id)) return;
    pending.current.add(item.id);
    setBusy([...pending.current]);
    setError(null);
    try { await cancel(item); }
    catch (cause) { setError(friendlyError(cause)); haptic("error"); }
    finally { pending.current.delete(item.id); setBusy([...pending.current]); }
  };
  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
    try {
      const answer = await api<RoutinesAnswer>(`/api/routines?since=${since}`);
      if (version === requestVersion.current) dispatch({ type: "routinesHydrated", routines: answer.routines, runs: answer.runs, since, missingDevices: answer.missingDevices });
    } catch {
      if (version === requestVersion.current) { setError(t("mobile.routines.loadError")); haptic("error"); }
    } finally { if (version === requestVersion.current) setLoading(false); }
  }, [dispatch]);
  useEffect(() => {
    if (open && state.routinesLoadState !== "ready") void load();
    return () => { requestVersion.current++; setLoading(false); };
  }, [open, load, state.routinesLoadState]);
  useEffect(() => { if (open) { setSelectedId(null); setArmed(null); setError(null); } }, [open, sheet.botId]);
  useEffect(() => { if (!armed) return; const timer = window.setTimeout(() => setArmed(null), 3000); return () => window.clearTimeout(timer); }, [armed]);
  const work = async (routine: Routine, action: "toggle" | "delete") => {
    if (pending.current.has(routine.id)) return;
    if (action === "delete") {
      const dialogs = systemDialogs();
      if (dialogs) {
        const outcome = await dialogs.alert({
          title: t("mobile.routines.delete"),
          message: routine.name,
          confirmLabel: t("mobile.routines.delete"),
          cancelLabel: t("common.cancel"),
          tone: "danger",
        });
        if (outcome !== "confirm") return;
      } else if (armed !== routine.id) {
        setArmed(routine.id);
        return;
      }
    }
    pending.current.add(routine.id);
    setBusy([...pending.current]);
    setError(null);
    try {
      const path = `/api/routines/${encodeURIComponent(routine.id)}`;
      if (action === "toggle") {
        const { routine: updated } = await api<{ routine: Routine }>(path, { method: "PATCH", body: JSON.stringify({ enabled: !routine.enabled }) });
        dispatch({ type: "routinePatched", routine: updated });
      } else {
        await api(path, { method: "DELETE" });
        dispatch({ type: "routineDeleted", routineId: routine.id });
        setArmed(null);
      }
    } catch (cause) { setError(friendlyError(cause, t(`mobile.routines.${action}Error`))); haptic("error"); }
    finally { pending.current.delete(routine.id); setBusy([...pending.current]); }
  };
  const askBot = bot ?? state.bots.find((entry) => entry.defaultBot && !entry.hidden) ?? state.bots.find((entry) => !entry.hidden);
  const loadFailed = state.routinesLoadState === "error" || error === t("mobile.routines.loadError") || followUpsFailed;
  const listError = error ?? (followUpsFailed ? t("mobile.routines.loadError") : null);
  const title = bot ? t("mobile.routines.botTitle", { name: bot.name }) : t("mobile.routines.title");
  return (
    <Sheet open={open} onClose={onClose} full title={title}>
      <div className="px-4">
        {listError && (!loadFailed || routines.length > 0) && <p role="alert" className="px-4 py-3 text-[14px] leading-5 text-danger">{listError}</p>}
        {loadFailed && routines.length === 0 && !loading && <EmptyState tone="error" tako={{ look: "sunflower", state: "sad" }} title={t("mobile.routines.loadErrorTitle")} body={t("mobile.routines.loadErrorBody")} action={{ label: t("mobile.routines.retry"), onClick: () => { void load(); void readFollowUps(); } }} className="pt-16" />}
        {(loading || state.routinesLoadState === "loading" && !error) && !routines.length && !followUps.length ? <div role="status" aria-label={t("mobile.routines.loading")}>{[0, 1, 2].map((key) => <div key={key} aria-hidden className="flex min-h-[84px] items-center gap-3 px-4 py-3"><span className="size-7 shrink-0 rounded-full bg-ink/[0.06]" /><span className="flex-1 space-y-2"><span className="block h-4 w-2/5 rounded-full bg-ink/[0.06]" /><span className="block h-3 w-3/5 rounded-full bg-ink/[0.05]" /></span></div>)}</div> : routines.length || followUps.length ? (
          <ul data-settings-card="" className="flex flex-col gap-[2px] overflow-hidden rounded-[16px] [&>*]:bg-menu [&_.mobile-row]:rounded-none">{routines.map((routine) => {
            const owner = state.bots.find((entry) => entry.id === routine.botId);
            return <li key={routine.id} aria-busy={busy.includes(routine.id)}>
              <SwipeRow actions={owner?.deviceOffline ? [] : [{ label: armed === routine.id ? t("mobile.routines.confirmDelete") : t("mobile.routines.delete"), danger: true, onPress: () => void work(routine, "delete") }]}>
                <div className={cn("flex items-center", owner?.deviceOffline && "pe-12")}>
                  <button type="button" onClick={() => { setSelectedId(routine.id); setError(null); setArmed(null); }} className="mobile-row flex min-h-[84px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-3 text-left">
                    {owner && <BotAvatar bot={owner} size={28} animated={false} label="" />}
                    <span className="min-w-0 flex-1"><span className="block truncate text-[16px] font-medium leading-[22px] text-ink">{routine.name}</span><span className="block text-[14px] leading-5 text-ink-secondary">{upperFirst(scheduleLabel(routine.schedule))}</span><span className="block text-[14px] leading-5 text-ink-secondary">{routineNextLabel(routine)}</span></span>
                  </button>
                  <div className="w-[68px] shrink-0 [&_button>span:first-child]:sr-only [&_button]:justify-center [&_button]:gap-0 [&_button]:px-2"><OffWhen off={owner?.deviceOffline}><SettingsSwitch label={t("mobile.routines.enable", { name: routine.name })} checked={routine.enabled} onChange={() => { if (!pending.current.has(routine.id)) { haptic("toggle"); void work(routine, "toggle"); } }} /></OffWhen></div>
                </div>
              </SwipeRow>
            </li>;
          })}{followUps.map((item) => {
            const owner = state.bots.find((entry) => entry.id === item.botId);
            return <li key={item.id} aria-busy={busy.includes(item.id)}><div className="flex items-center pe-4">
              <button type="button" onClick={() => (item.kind === "again" ? setSelectedId(item.routineId) : setOpenWaitId(item.id))} className="mobile-row flex min-h-[84px] min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left">
              {owner && <BotAvatar bot={owner} size={28} animated={false} label="" />}
              <span className="min-w-0 flex-1"><span className="block truncate text-[16px] font-medium leading-[22px] text-ink">{item.name}</span><span className="block text-[14px] leading-5 text-ink-secondary">{followUpWhen(item)}</span></span>
              </button>
              <OffWhen off={owner?.deviceOffline}><button type="button" disabled={busy.includes(item.id)} aria-label={t("botPanel.followUp.cancel", { name: item.name })} onClick={() => void cancelFollowUp(item)} className="mobile-press h-11 shrink-0 rounded-full bg-ink/[0.05] px-4 text-[15px] font-medium text-ink disabled:opacity-40">{t("common.cancel")}</button></OffWhen>
            </div></li>;
          })}</ul>
        ) : !error && !loadFailed && !missing.length && state.routinesLoadState === "ready" ? <EmptyState tako={{ look: "sunflower" }} title={t("mobile.routines.empty")} body={t("mobile.routines.emptyHint")} action={askBot ? { label: t("mobile.routines.ask", { name: askBot.name }), onClick: () => { onClose(); onOpenChat(askBot.id); } } : undefined} className="pt-16" /> : null}
        {!loadFailed && <MissingDevicesLine devices={missing} className="px-4 py-3 text-[14px] leading-5" />}
      </div>
      <RoutinePage id={selectedId} onClose={() => setSelectedId(null)} onOpenCopy={setSelectedId} closeSheetForChat={(owner) => { onClose(); onOpenChat(owner.id); }} />
      <FollowUpPage id={openWaitId} onClose={() => setOpenWaitId(null)} closeSheetForChat={(owner) => { onClose(); onOpenChat(owner.id); }} />
    </Sheet>
  );
}
