import { useEffect, useState } from "react";
import { Box, TriangleAlert } from "@/icons";

import { activeLocale, t } from "@/lib/i18n";
import { api, openBot, useStore, type Bot } from "@/state/store";

import { BotAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { archivableChief } from "./bot-archive";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { rowCls, RowText } from "@/components/molecules/ListRows";
import { PageIntro, SIMPLE_CARD, SettingsGroup, SettingsLook } from "@/components/molecules/SettingsPrimitives";
import { Dialog } from "@/components/molecules/Dialog";
import { useSteadyRows } from "@/lib/use-steady-rows";
import { friendlyError } from "@/lib/plain-error";
import type { SaveAnswer } from "@/lib/model-for-all";

export type BotConfirmKind = "archive" | "delete";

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
        body: chief ? `${t("confirm.botDeleteChief")} ${t("confirm.botDelete")}` : t("confirm.botDelete"),
        confirmLabel: t("common.delete"),
        tone: "danger" as const,
        art: <TriangleAlert size={24} className="text-danger" />,
      };
}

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
          <Button size="row" busy={restoring} disabled={disabled || deleting} onClick={onRestore}>{t("sidebar.archived.restore")}</Button>
          <Button size="row" busy={deleting} disabled={disabled} aria-label={t("sidebar.archived.deleteAria", { name: bot.name })} onClick={onDelete}>{t("common.delete")}</Button>
        </div>
      )}
    </div>
  );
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
  const [busyId, setBusyId] = useState<string | null>(null);
  const [restoringAll, setRestoringAll] = useState(false);
  const [restoredIds, setRestoredIds] = useState<ReadonlySet<string>>(new Set());
  const rows = useSteadyRows(bots, (bot) => bot.id, busyId ? new Set([...restoredIds, busyId]) : restoredIds);
  const [pendingDelete, setPendingDelete] = useState<Bot | "all" | null>(null);
  const [error, setError] = useState("");
  const deleting = bots.some((bot) => Boolean(state.deletingBots[bot.id]));
  const locked = restoringAll || Boolean(busyId) || deleting;

  useEffect(() => {
    if (rows.length === 0) onClose();
  }, [rows.length, onClose]);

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

  return (
    <Dialog
      size="list"
      title={t("sidebar.archived.title")}
      dismissible={!locked}
      onClose={onClose}
    >
      <SettingsLook>
        <PageIntro>{t("sidebar.archived.subtitle")}</PageIntro>
        <SettingsGroup label={t("sidebar.archived.count", { count: bots.length })} actions={bots.length > 0 && (
          <div className="flex gap-2">
            {bots.length > 1 && <Button size="row" busy={restoringAll} disabled={locked} onClick={() => void restoreAll()}>{t("sidebar.archived.restoreAll")}</Button>}
            <Button size="row" disabled={locked} onClick={() => setPendingDelete("all")}>{t("sidebar.archived.deleteAll")}</Button>
          </div>
        )}>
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
      </SettingsLook>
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
    </Dialog>
  );
}
