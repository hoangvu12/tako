import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { Pressable } from "@/components/atoms/Pressable";
import { Link2Off, Loader2, LogIn, RefreshCw } from "@/icons";
import { cn } from "@/lib/cn";
import { modelsAwaitEngine } from "@/lib/engine-rail";
import { t } from "@/lib/i18n";
import type { PickerAiTab } from "@/lib/model-picker-tabs";
import type { MenuGroup, MenuModelRow } from "@/lib/simple-model-menu";
import type { ModelPickerFaceProps } from "./ModelPickerFace";
import { Forward, Gutter, ModelRow, PickedTick, StillLooking } from "./ModelRow";
import { MENU_ICON, MENU_LABEL, MENU_NOTE, MENU_ROW, MENU_ROWS, MENU_STROKE, PICKED_ROW } from "./picker-look";

const UNDER_THE_NAMES = "ps-8 drawer:ps-4";

export function AiList({ group, busy, waitingStarKey, onPick, onToggleStar, onCheckAgain, onSetUp }: { group: MenuGroup; busy: boolean } & Pick<ModelPickerFaceProps, "waitingStarKey" | "onPick" | "onToggleStar" | "onCheckAgain" | "onSetUp">) {
  const { instance, body } = group;
  if (body.kind === "empty") {
    return body.loading || (busy && modelsAwaitEngine(instance)) ? (
      <StillLooking>{t("model.loadingModels", { name: group.provider })}</StillLooking>
    ) : (
      <>
        {body.failed
          ? <p role="alert" className={cn(MENU_NOTE, UNDER_THE_NAMES)}>{t("model.simple.checkFailed")}</p>
          : body.problem
            ? <p data-picker-models-problem={body.problem.kind} className={cn(MENU_NOTE, UNDER_THE_NAMES)}>{body.problem.line}</p>
            : <p className={cn(MENU_NOTE, UNDER_THE_NAMES)}>{t("model.simple.noModels")}</p>}
        <Pressable data-menu-row data-picker-refresh tabIndex={-1} disabled={busy} onClick={() => onCheckAgain(instance)} className={cn(MENU_ROW, "drawer:rounded-[16px]")}>
          <Gutter>
            {busy
              ? <Loader2 size={14} className="animate-spin text-ink-secondary" aria-hidden="true" />
              : <RefreshCw size={16} strokeWidth={MENU_STROKE} className={MENU_ICON} aria-hidden="true" />}
          </Gutter>
          <span className="min-w-0 flex-1 truncate">{t("common.checkAgain")}</span>
        </Pressable>
      </>
    );
  }
  if (body.kind !== "models") return null;
  const localFrom = body.localFrom ?? body.rows.length;
  const listed = (rows: readonly MenuModelRow[]) => rows.length > 0 && (
    <div className={MENU_ROWS}>
      {rows.map((row) => <ModelRow key={row.option.id} instance={instance} row={row} waiting={waitingStarKey === row.star} onPick={onPick} onToggleStar={onToggleStar} />)}
    </div>
  );
  return (
    <>
      {listed(body.rows.slice(0, localFrom))}
      {localFrom < body.rows.length && <div className={MENU_LABEL}>{t("model.localModels")}</div>}
      {listed(body.rows.slice(localFrom))}
      {body.probing && (
        <StillLooking>{t("model.lookingLocal")}</StillLooking>
      )}
      {body.signInForOwn && onSetUp && (
        <Pressable data-menu-row data-picker-own-sign-in tabIndex={-1} onClick={() => onSetUp(instance)} className={cn(MENU_ROW, "drawer:mt-3 drawer:rounded-[16px]")}>
          <Gutter><LogIn size={16} strokeWidth={MENU_STROKE} className={MENU_ICON} aria-hidden="true" /></Gutter>
          <span className="min-w-0 flex-1 truncate">{t("model.simple.signInForOwn", { name: group.provider })}</span>
          <Forward />
        </Pressable>
      )}
    </>
  );
}

export function AccountList({ ai, shown, iconSize, onShow, onDisconnect }: { ai: PickerAiTab; shown: MenuGroup; iconSize: number; onShow: (instanceId: string) => void } & Pick<ModelPickerFaceProps, "onDisconnect">) {
  return (
    <>
      <div className={MENU_LABEL}>{t("model.account")}</div>
      <div className={MENU_ROWS}>{ai.accounts.map((account) => (
        <Pressable key={account.instance.instanceId} data-menu-row data-picker-account={account.instance.instanceId} tabIndex={-1} aria-pressed={account === shown}
          onClick={() => onShow(account.instance.instanceId)} className={cn(MENU_ROW, PICKED_ROW)}>
          <Gutter><InstanceProviderMark instance={account.instance} size={iconSize} subtle /></Gutter>
          <span className="min-w-0 flex-1 truncate">{account.account ?? account.instance.displayName}</span>
          {account === shown && <PickedTick />}
        </Pressable>
      ))}</div>
      {onDisconnect && (
        <Pressable data-menu-row data-picker-disconnect={shown.instance.instanceId} tabIndex={-1} onClick={() => onDisconnect(shown.instance, shown.provider)} className={cn(MENU_ROW, "mt-1 drawer:mt-3 drawer:rounded-[16px]")}>
          <Gutter><Link2Off size={16} strokeWidth={MENU_STROKE} className={MENU_ICON} aria-hidden="true" /></Gutter>
          <span className="min-w-0 flex-1 truncate">{t("model.picker.disconnect", { name: shown.account ?? shown.provider })}</span>
        </Pressable>
      )}
    </>
  );
}
