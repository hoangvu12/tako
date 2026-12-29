import { useEffect, useRef, useState } from "react";
import { Switch } from "@/components/atoms/Switch";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { LoadFailed } from "@/components/molecules/LoadFailed";
import { MissingDevicesLine } from "@/components/molecules/MissingDevicesLine";
import { Problem } from "@/components/molecules/Problem";
import { OffWhen } from "@/components/organisms/app-frame/OfflineDevice";
import { EVERY_BOT, followUpWhen, useBotFollowUps, useCancelFollowUp, type FollowUp } from "@/lib/bot-follow-ups";
import { rowCls, rowTitleCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { routineNextLabel } from "@/lib/routine-display";
import { upperFirst } from "@/lib/lower-first";
import { plainWhen } from "@/lib/automations";
import type { Routine } from "@/lib/routines";
import { useAskForRoutines, useRoutineSends } from "@/state/server-data/routines";
import { useStore } from "@/state/store";
import { Sheet } from "../Sheet";
import { FollowUpPage } from "../FollowUpPage";
import { RoutinePage } from "../RoutinePage";
import { haptic } from "../haptics";
import { SwipeRow } from "./SwipeRow";
import { EmptyState } from "../Illustration";
import { LoadingRows } from "./LoadingRows";
import type { SheetPageProps } from "./registry";

const itemCls = cn(rowCls, "block p-0");
const openCls = "flex min-h-[84px] min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left";

export function RoutinesSheet({ sheet, open, onClose, onOpenChat }: SheetPageProps<"routines">) {
  const { state } = useStore();
  const sends = useRoutineSends();
  const { isAsking, ask } = useAskForRoutines();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openWaitId, setOpenWaitId] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string[]>([]);
  const pending = useRef(new Set<string>());
  const [notSaved, setNotSaved] = useState<{ id: string; reason: string } | null>(null);
  const bot = state.bots.find((entry) => entry.id === sheet.botId);
  const routines = state.routines.filter((routine) => !sheet.botId || routine.botId === sheet.botId);
  const { followUps, missing: missingFollowUps, failed: followUpsFailed, retry: readFollowUps } = useBotFollowUps(sheet.botId ?? EVERY_BOT, state.routineRuns);
  const offline = state.bots.flatMap((entry) => (entry.deviceOffline && entry.device ? [entry.device] : []));
  const unread = [...new Map([...state.routinesMissing, ...missingFollowUps, ...offline].map((device) => [device.id, device])).values()];
  const missing = sheet.botId ? unread.filter((device) => device.id === bot?.device?.id) : unread;
  const cancel = useCancelFollowUp();
  const cancelFollowUp = async (item: FollowUp) => {
    if (pending.current.has(item.id)) return;
    pending.current.add(item.id);
    setBusy([...pending.current]);
    setNotSaved(null);
    try { await cancel(item); }
    catch (cause) { setNotSaved({ id: item.id, reason: friendlyError(cause) }); haptic("error"); }
    finally { pending.current.delete(item.id); setBusy([...pending.current]); }
  };
  const { routinesLoadState } = state, isLoading = isAsking || routinesLoadState === "loading";
  useEffect(() => { if (open && routinesLoadState === "error") void ask(); }, [open]);
  useEffect(() => { if (open) { setSelectedId(null); setArmed(null); setNotSaved(null); } }, [open, sheet.botId]);
  useEffect(() => { if (!armed) return; const timer = window.setTimeout(() => setArmed(null), 3000); return () => window.clearTimeout(timer); }, [armed]);
  const work = async (routine: Routine, action: "toggle" | "delete") => {
    if (pending.current.has(routine.id)) return;
    if (action === "delete" && armed !== routine.id) { setArmed(routine.id); return; }
    pending.current.add(routine.id);
    setBusy([...pending.current]);
    setNotSaved(null);
    try {
      if (action === "toggle") await sends.change(routine.id, { enabled: !routine.enabled });
      else {
        await sends.remove(routine.id);
        setArmed(null);
      }
    } catch (cause) { setNotSaved({ id: routine.id, reason: friendlyError(cause, t(`mobile.routines.${action}Error`)) }); haptic("error"); }
    finally { pending.current.delete(routine.id); setBusy([...pending.current]); }
  };
  const askBot = bot ?? state.bots.find((entry) => entry.defaultBot && !entry.hidden) ?? state.bots.find((entry) => !entry.hidden);
  const askAgain = () => Promise.all([ask(), readFollowUps()]);
  const loadFailed = state.routinesLoadState === "error" || followUpsFailed;
  const whyNotSaved = (id: string) => <Problem at="row" className="ps-14">{notSaved?.id === id && notSaved.reason}</Problem>;
  const title = bot ? t("mobile.routines.botTitle", { name: bot.name }) : t("mobile.routines.title");
  return (
    <Sheet open={open} onClose={onClose} full title={title}>
      <div className="px-4">
        {loadFailed && routines.length > 0 && <Rows className="mb-3"><LoadFailed askAgain={askAgain}>{t("botPanel.routines.loadError")}</LoadFailed></Rows>}
        {loadFailed && routines.length === 0 && !isLoading && <EmptyState tone="error" tako={{ look: "sunflower", state: "sad" }} title={t("mobile.routines.loadErrorTitle")} body={t("mobile.routines.loadErrorBody")} action={{ label: t("common.tryAgain"), onClick: () => void askAgain() }} className="pt-16" />}
        {isLoading && !routines.length && !followUps.length ? <LoadingRows label={t("mobile.routines.loading")} /> : routines.length || followUps.length ? (
          <Rows><ul>{routines.map((routine) => {
            const owner = state.bots.find((entry) => entry.id === routine.botId);
            return <li key={routine.id} className={itemCls} aria-busy={busy.includes(routine.id)}>
              <SwipeRow actions={owner?.deviceOffline ? [] : [{ label: armed === routine.id ? t("mobile.routines.confirmDelete") : t("mobile.routines.delete"), danger: true, onPress: () => void work(routine, "delete") }]}>
                <div className={cn("flex items-center", owner?.deviceOffline && "pe-12")}>
                  <Pressable onClick={() => { setSelectedId(routine.id); setNotSaved(null); setArmed(null); }} className={openCls}>
                    {owner && <BotAvatar bot={owner} size={28} animated={false} label="" />}
                    <span className="min-w-0 flex-1"><span className={cn(rowTitleCls, "block truncate")}>{routine.name}</span><span className="block text-body text-ink-secondary">{upperFirst(plainWhen(routine.schedule))}</span><span className="block text-body text-ink-secondary">{routineNextLabel(routine, owner)}</span></span>
                  </Pressable>
                  <div className="flex w-[68px] shrink-0 justify-center"><OffWhen off={owner?.deviceOffline}><Switch aria-label={t("mobile.routines.enable", { name: routine.name })} checked={routine.enabled} disabled={owner?.hidden} onCheckedChange={() => { if (!pending.current.has(routine.id)) { haptic("toggle"); void work(routine, "toggle"); } }} /></OffWhen></div>
                </div>
              </SwipeRow>
              {whyNotSaved(routine.id)}
            </li>;
          })}{followUps.map((item) => {
            const owner = state.bots.find((entry) => entry.id === item.botId);
            return <li key={item.id} className={itemCls} aria-busy={busy.includes(item.id)}><div className="flex items-center pe-4">
              <Pressable onClick={() => (item.kind === "again" ? setSelectedId(item.routineId) : setOpenWaitId(item.id))} className={openCls}>
              {owner && <BotAvatar bot={owner} size={28} animated={false} label="" />}
              <span className="min-w-0 flex-1"><span className={cn(rowTitleCls, "block truncate")}>{item.name}</span><span className="block text-body text-ink-secondary">{followUpWhen(item)}</span></span>
              </Pressable>
              <OffWhen off={owner?.deviceOffline}><Button disabled={busy.includes(item.id)} aria-label={t("botPanel.followUp.cancel", { name: item.name })} onClick={() => void cancelFollowUp(item)}>{t("common.cancel")}</Button></OffWhen>
            </div>{whyNotSaved(item.id)}</li>;
          })}</ul></Rows>
        ) : !loadFailed && !missing.length && state.routinesLoadState === "ready" ? <EmptyState tako={{ look: "sunflower" }} title={t("mobile.routines.empty")} body={bot ? t("mobile.routines.emptyHintBot", { name: bot.name }) : t("mobile.routines.emptyHint")} action={askBot ? { label: t("mobile.routines.ask", { name: askBot.name }), onClick: () => { onClose(); onOpenChat(askBot.id); } } : undefined} className="pt-16" /> : null}
        {!loadFailed && <MissingDevicesLine devices={missing} className="px-4 py-3 text-body" />}
      </div>
      <RoutinePage id={selectedId} onClose={() => setSelectedId(null)} onOpenCopy={setSelectedId} closeSheetForChat={(owner) => { onClose(); onOpenChat(owner.id); }} />
      <FollowUpPage id={openWaitId} onClose={() => setOpenWaitId(null)} closeSheetForChat={(owner) => { onClose(); onOpenChat(owner.id); }} />
    </Sheet>
  );
}
