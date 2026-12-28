import { t } from "@/lib/i18n";
import type { BotDesktop, DesktopSaves } from "@/state/server-data/bot-desktops";
import type { LocaleKey } from "@/locales";
import { CornerDownRight } from "@/icons";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { ItemRow } from "@/components/molecules/ListRows";
import { cn } from "@/lib/cn";

type StateWord = "inUse" | "running" | "restarting" | "removing" | "stopped" | "paused" | "attention";

const STATE_WORDS: Record<BotDesktop["state"], StateWord> = {
  created: "stopped", exited: "stopped", running: "running", restarting: "restarting", removing: "removing", paused: "paused", dead: "attention", unknown: "attention",
};
const STATE_LABELS: Record<StateWord, LocaleKey> = {
  inUse: "vm.state.inUse", running: "vm.state.running", restarting: "vm.state.restarting", removing: "vm.state.removing",
  stopped: "vm.state.stopped", paused: "vm.state.paused", attention: "vm.state.attention",
};
const STATE_TONES: Record<StateWord, string> = {
  inUse: "text-success", running: "text-success", stopped: "text-ink-secondary", paused: "text-ink-secondary",
  restarting: "text-warning", removing: "text-warning", attention: "text-warning",
};

const shortId = (name: string) => /-([a-f0-9]{12})$/i.exec(name)?.[1]?.slice(-8).toLowerCase() ?? name;
const titleOf = (desktop: BotDesktop) => desktop.orphaned ? t("vm.vps.orphan", { id: shortId(desktop.name) }) : t("vm.desktop.of", { name: desktop.ownerName ?? "" });

export function BotDesktopRow({ desktop, saves, isLocked, where }: { desktop: BotDesktop; saves: DesktopSaves; isLocked: boolean; where?: string }) {
  const word = saves.doing(desktop) ?? (desktop.inUse ? "inUse" : STATE_WORDS[desktop.state]);
  const title = titleOf(desktop), notDone = saves.notDone(desktop);
  const restart = async () => {
    if (await askConfirm({ title: t("vm.desktop.restartTitle", { name: title }), body: t("vm.desktop.restartBody"), confirmLabel: t("vm.vps.restart"), tone: "neutral" })) await saves.restart(desktop);
  };
  const remove = async () => {
    if (await askConfirm({ title: t("settings.computers.removeTitle", { name: title }), body: t("vm.desktop.removeBody"), confirmLabel: t("vm.vps.remove") })) await saves.remove(desktop);
  };
  return (
    <ItemRow data-panel-row="bot-desktop" icon={CornerDownRight} title={title} hint={notDone ? <span role="alert" className="text-danger">{notDone}</span> : [desktop.device?.name, where, desktop.inUse && t("vm.vps.stopFirst")].filter(Boolean).join(" · ")}>
      <span role="status" className={cn("shrink-0 text-[13px] leading-[18px]", STATE_TONES[word])}>{t(STATE_LABELS[word])}</span>
      {!desktop.orphaned && (desktop.state === "running" || desktop.state === "restarting") && (
        <button type="button" className="ui-button" disabled={isLocked} title={t("vm.vps.restartTitle")} aria-label={t("vm.desktop.restartNamed", { name: title })} onClick={() => void restart()}>
          {t("vm.vps.restart")}
        </button>
      )}
      <button type="button" className="ui-button" disabled={isLocked || desktop.inUse} aria-label={t("vm.desktop.removeNamed", { name: title })} onClick={() => void remove()}>
        {t("vm.vps.remove")}
      </button>
    </ItemRow>
  );
}
