import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Box, Loader2, Trash2, TriangleAlert, X } from "../icons";

import { activeLocale, t } from "@/lib/i18n";
import { api, openBot, useStore, type Bot } from "@/state/store";

import { BotAvatar } from "./Avatar";
import { archivableChief } from "./bot-archive";
import { ConfirmDialog } from "./ConfirmDialog";
import { cn } from "@/lib/cn";
import { rowCls, RowText } from "./ListRows";
import { SIMPLE_BUTTONS, SIMPLE_CARD, SettingsGroup } from "./SettingsPrimitives";
import { SteadyLabel } from "./ui/SteadyLabel";
import { useSteadyRows } from "@/lib/use-steady-rows";
import { compactBackdropStyle, compactSheetStyle } from "./compact-settings-sheet";
import "../styles/settings.css";
import { friendlyError } from "@/lib/plain-error";
import type { SaveAnswer } from "@/lib/model-for-all";

const dangerPillCls = "ui-button text-danger! enabled:hover:bg-danger/10!";

export type BotConfirmKind = "archive" | "delete";

/** `chief`: deleting a Chief of Staff, whose chats hold the team's whole setup, which archiving it would keep. */
export function botConfirmCopy(kind: BotConfirmKind, name: string, chief = false) {
  return kind === "archive"
    ? {
        title: t("sidebar.confirm.archiveTitle", { name }),
        body: t("confirm.botArchive"),
        confirmLabel: t("sidebar.bot.archive"),
        tone: "neutral" as const,
        art: <Box size={24} className="text-ink-secondary" />,
      }
    : {
        title: t("sidebar.confirm.deleteTitle", { name }),
        // a Chief's own line suggests archiving; it still says what deleting takes with it
        body: chief ? `${t("confirm.botDeleteChief")} ${t("confirm.botDelete")}` : t("confirm.botDelete"),
        confirmLabel: t("common.delete"),
        tone: "danger" as const,
        art: <TriangleAlert size={24} className="text-danger" />,
      };
}

/** The dialog that asks before a bot is archived or deleted; deleting a Chief of Staff offers to archive it instead. */
export function botConfirmProps(confirm: { kind: BotConfirmKind; bot: Bot } | null, bots: readonly Bot[], act: {
  archive: (bot: Bot) => void;
  remove: (bot: Bot) => void;
  archiveInstead: (chief: Bot) => void;
}) {
  const chief = confirm?.kind === "delete" ? archivableChief(bots, confirm.bot.id) : undefined;
  return {
    open: confirm !== null,
    offWithDeviceOf: bots.find((bot) => bot.id === confirm?.bot.id),
    ...(confirm ? botConfirmCopy(confirm.kind, confirm.bot.name, Boolean(chief)) : botConfirmCopy("archive", "")),
    alternative: chief ? { label: t("sidebar.confirm.archiveInstead"), onClick: () => act.archiveInstead(chief) } : undefined,
    onConfirm: () => {
      if (!confirm) return;
      if (confirm.kind === "archive") act.archive(confirm.bot);
      else act.remove(confirm.bot);
    },
  };
}

const namesOf = (bots: readonly Bot[]) => new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(bots.map((bot) => bot.name));

export function archivedDeleteAllCopy(bots: readonly Bot[]) {
  const going = bots.filter((bot) => !bot.deviceOffline);
  const staying = Map.groupBy(bots.filter((bot) => bot.deviceOffline), (bot) => bot.device?.name ?? "");
  const partly = staying.size > 0 && going.length > 0;
  return {
    title: partly ? t("sidebar.archived.deleteSomeTitle", { count: going.length, total: bots.length }) : t("sidebar.archived.deleteAllTitle"),
    body: [
      ...(going.length ? [t("sidebar.archived.willDelete", { names: namesOf(going) }), t("confirm.archivedDeleteAll")] : []),
      ...[...staying].map(([device, kept]) => t("sidebar.archived.willStay", { names: namesOf(kept), device })),
    ].join(" "),
    confirmLabel: partly ? t("task.bulk.delete", { count: going.length }) : t("sidebar.archived.deleteAll"),
    tone: "danger" as const,
    offWithDeviceOf: going.length ? undefined : bots[0],
  };
}

export function ArchivedBotRow({
  bot,
  restored = false,
  restoring,
  deleting,
  disabled,
  onRestore,
  onDelete,
}: {
  bot: Bot;
  restored?: boolean;
  restoring: boolean;
  deleting: boolean;
  disabled: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  return (
    <div className={rowCls}>
      <BotAvatar bot={bot} state="happy" size={24} animated={false} />
      <RowText title={bot.name} hint={bot.title || t("sidebar.archived.botFallback")} />
      {restored ? <span role="status" data-panel-value="" className="shrink-0 text-[13px] leading-[18px]">{t("sidebar.archived.restoredHere")}</span> : (
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={onRestore} disabled={disabled || deleting} className="ui-button">
            <SteadyLabel words={[t("sidebar.archived.restore")]}>{restoring ? <Loader2 size={12} aria-label={t("sidebar.archived.restore")} className="animate-spin" /> : t("sidebar.archived.restore")}</SteadyLabel>
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={disabled || deleting}
            aria-label={t("sidebar.archived.deleteAria", { name: bot.name })}
            className={dangerPillCls}
          >
            {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
            {t("common.delete")}
          </button>
        </div>
      )}
    </div>
  );
}

function keepTabInside(event: KeyboardEvent, root: HTMLElement | null) {
  if (!root || event.defaultPrevented) return;
  const controls = [...root.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled])")];
  const first = controls[0], last = controls.at(-1);
  if (!first || !last) { event.preventDefault(); root.focus(); return; }
  const at = document.activeElement;
  if (!root.contains(at) || at === root) { event.preventDefault(); (event.shiftKey ? last : first).focus(); return; }
  if (event.shiftKey && at === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && at === last) { event.preventDefault(); first.focus(); }
}

export function ArchivedBotsPanel({
  bots,
  onClose,
  onDone,
}: {
  bots: Bot[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { state, dispatch } = useStore();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [restoringAll, setRestoringAll] = useState(false);
  const [restoredIds, setRestoredIds] = useState<ReadonlySet<string>>(new Set());
  const rows = useSteadyRows(bots, (bot) => bot.id, busyId ? new Set([...restoredIds, busyId]) : restoredIds);
  const [pendingDelete, setPendingDelete] = useState<Bot | "all" | null>(null);
  const [error, setError] = useState("");
  const deleting = bots.some((bot) => Boolean(state.deletingBots[bot.id]));
  const confirming = pendingDelete !== null;
  const locked = restoringAll || Boolean(busyId) || deleting || confirming;

  useEffect(() => {
    if (rows.length === 0) onClose();
  }, [rows.length, onClose]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !locked) onClose();
      if (event.key === "Tab" && !confirming) keepTabInside(event, dialogRef.current);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirming, locked, onClose]);

  const restore = async (bot: Bot) => {
    setBusyId(bot.id);
    setError("");
    try {
      const response = await api(`/api/bots/${bot.id}`, {
        method: "PATCH",
        body: JSON.stringify({ hidden: false }),
      });
      setRestoredIds((ids) => new Set([...ids, bot.id]));
      dispatch({ type: "botPatched", bot: response.bot });
      openBot(dispatch, response.bot);
      onDone(t("sidebar.archived.restored", { name: bot.name }));
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setBusyId(null);
    }
  };

  const restoreAll = async () => {
    setRestoringAll(true);
    setError("");
    const results = await Promise.allSettled(
      bots.map((bot) =>
        api(`/api/bots/${bot.id}`, {
          method: "PATCH",
          body: JSON.stringify({ hidden: false }),
        }),
      ),
    );
    const restored = results.flatMap((result) => (result.status === "fulfilled" ? [result.value.bot as Bot] : []));
    const left = bots.filter((_, index) => results[index]!.status === "rejected");
    setRestoredIds((ids) => new Set([...ids, ...restored.map((bot) => bot.id)]));
    for (const bot of restored) dispatch({ type: "botPatched", bot });
    setRestoringAll(false);
    if (restored[0]) openBot(dispatch, restored[0]);
    if (restored.length > 0) {
      onDone(restored.length === 1 ? t("sidebar.archived.restoredOne") : t("sidebar.archived.restoredMany", { count: restored.length }));
    }
    if (left.length === 0) {
      onClose();
      return;
    }
    const reason = results.find((result): result is PromiseRejectedResult => result.status === "rejected")!.reason;
    setError(t("sidebar.archived.restoreFailed", { names: namesOf(left), reason: friendlyError(reason) }));
  };

  const deleteAll = async () => {
    setError("");
    const answers = await Promise.all(bots.filter((bot) => !bot.deviceOffline).map((bot) => new Promise<{ bot: Bot; answer: SaveAnswer }>((resolve) => {
      dispatch({ type: "deleteBot", botId: bot.id, onSettled: (answer) => resolve({ bot, answer }) });
    })));
    const deleted = answers.filter(({ answer }) => answer.saved).map(({ bot }) => bot);
    const refused = Map.groupBy(answers.flatMap(({ bot, answer }) => (answer.saved ? [] : [{ bot, reason: answer.reason }])), ({ reason }) => reason);
    if (deleted.length) onDone(t("sidebar.archived.deleted", { names: namesOf(deleted) }));
    setError([...refused].map(([reason, kept]) => t("sidebar.archived.notDeleted", { names: namesOf(kept.map(({ bot }) => bot)), reason })).join(" "));
  };

  return createPortal(
    <div
      data-settings-sheet
      data-settings-look="simple"
      className="settings-scrim z-50"
      onMouseDown={(event) => event.target === event.currentTarget && !locked && onClose()}
    >
      <div aria-hidden="true" className="settings-backdrop" style={compactBackdropStyle} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="archived-bots-title"
        tabIndex={-1}
        className="settings-dialog"
        style={{ ...compactSheetStyle(560), maxHeight: "min(640px, calc(100dvh - 2 * var(--dialog-edge, 16px)))" }}
      >
        <section className="settings-panel min-h-0">
          <button type="button" onClick={onClose} disabled={locked} className="settings-close disabled:opacity-40" aria-label={t("sidebar.archived.close")}>
            <X size={14} />
          </button>
          <header className="settings-pane-header max-sm:ps-8!">
            <h2 id="archived-bots-title" className="settings-pane-title">{t("sidebar.archived.title")}</h2>
            <div className={cn("flex min-h-8 items-center gap-1", SIMPLE_BUTTONS)}>
              {bots.length > 1 && (
                <button type="button" onClick={() => void restoreAll()} disabled={locked} className="ui-button">
                  <SteadyLabel words={[t("sidebar.archived.restoreAll")]}>{restoringAll ? <Loader2 size={12} aria-label={t("sidebar.archived.restoreAll")} className="animate-spin" /> : t("sidebar.archived.restoreAll")}</SteadyLabel>
                </button>
              )}
              {bots.length > 0 && (
                <button type="button" onClick={() => setPendingDelete("all")} disabled={locked} className={dangerPillCls}>
                  <Trash2 size={12} />
                  {t("sidebar.archived.deleteAll")}
                </button>
              )}
            </div>
          </header>
          <div className="settings-scroll">
            <div className={cn("settings-pane", SIMPLE_BUTTONS)} style={{ gap: 20, paddingBottom: 20 }}>
              <p className="m-0 px-3.5 max-sm:px-4 text-[13px] leading-[18px] tracking-[0.015em] text-ink-secondary text-pretty">{t("sidebar.archived.subtitle")}</p>
              <SettingsGroup label={t("sidebar.archived.count", { count: bots.length })}>
                <div data-settings-rows="" className={SIMPLE_CARD}>
                  {rows.map((bot) => (
                    <ArchivedBotRow
                      key={bot.id}
                      bot={bot}
                      restored={restoredIds.has(bot.id)}
                      restoring={busyId === bot.id}
                      deleting={Boolean(state.deletingBots[bot.id])}
                      disabled={locked}
                      onRestore={() => void restore(bot)}
                      onDelete={() => setPendingDelete(bot)}
                    />
                  ))}
                </div>
              </SettingsGroup>
              {error && <p role="alert" className="m-0 px-3.5 max-sm:px-4 text-[13px] leading-[18px] text-danger">{error}</p>}
            </div>
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={pendingDelete !== null}
        {...(pendingDelete === "all"
          ? archivedDeleteAllCopy(bots)
          : { ...botConfirmCopy("delete", pendingDelete?.name ?? ""), offWithDeviceOf: bots.find((bot) => bot.id === pendingDelete?.id) })}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          if (target === "all") return void deleteAll();
          dispatch({ type: "deleteBot", botId: target.id });
        }}
      />
    </div>,
    document.body,
  );
}
