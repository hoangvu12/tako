import type { DeviceName, MissingDevices } from "../../../../packages/shared/device-link";
import { useRereadOn } from "@/lib/list-changes";
import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { CornerDownRight } from "../icons";
import { askConfirm } from "./ConfirmDialog";
import { ItemRow } from "./ListRows";
import { cn } from "@/lib/cn";

export interface BotDesktop {
  name: string;
  state: "created" | "restarting" | "running" | "removing" | "paused" | "exited" | "dead" | "unknown";
  vpsAlias: string;
  ownerName: string | null;
  orphaned: boolean;
  inUse: boolean;
  device?: DeviceName;
}

interface BotDesktopsView extends MissingDevices {
  configured: boolean;
  available: boolean;
  problem: string | null;
  instances: BotDesktop[];
}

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

export function useBotDesktops() {
  const [desktops, setDesktops] = useState<BotDesktop[]>([]);
  const [missing, setMissing] = useState<readonly DeviceName[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [acting, setActing] = useState<{ name: string; doing: "restarting" | "removing" } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const read = useCallback(async () => {
    try {
      const view = await api<BotDesktopsView>("/api/computers/vps");
      setDesktops(view.instances);
      setMissing(view.missingDevices ?? []);
      setProblem(view.configured && !view.available ? view.problem ?? t("vm.err.vpsUnavailable") : null);
    } catch (cause) {
      setProblem(friendlyError(cause, t("vm.err.vpsUnavailable")));
    }
  }, []);
  useEffect(() => { void read(); }, [read]);
  useRereadOn(["bot-desktops"], () => void read());

  const run = async (desktop: BotDesktop, doing: "restarting" | "removing", body: object) => {
    setActing({ name: desktop.name, doing });
    setError(null);
    try {
      await api(`/api/computers/vps/${encodeURIComponent(desktop.name)}/${doing === "restarting" ? "restart" : "remove"}`, { method: "POST", body: JSON.stringify(body) });
      await read();
    } catch (cause) {
      setError(friendlyError(cause, t(doing === "restarting" ? "vm.vpsRestartError" : "vm.vpsRemoveError")));
    } finally {
      setActing(null);
    }
  };
  const restart = async (desktop: BotDesktop) => {
    if (await askConfirm({ title: t("vm.desktop.restartTitle", { name: titleOf(desktop) }), body: t("vm.desktop.restartBody"), confirmLabel: t("vm.vps.restart"), tone: "neutral" })) {
      await run(desktop, "restarting", {});
    }
  };
  const remove = async (desktop: BotDesktop) => {
    if (await askConfirm({ title: t("settings.computers.removeTitle", { name: titleOf(desktop) }), body: t("vm.desktop.removeBody"), confirmLabel: t("vm.vps.remove") })) {
      await run(desktop, "removing", { confirmName: desktop.name, alias: desktop.vpsAlias });
    }
  };
  return { desktops, missing, problem, error, acting, read, restart, remove };
}

export function BotDesktopRow({ desktop, on, where }: { desktop: BotDesktop; on: ReturnType<typeof useBotDesktops>; where?: string }) {
  const word = on.acting?.name === desktop.name ? on.acting.doing : desktop.inUse ? "inUse" : STATE_WORDS[desktop.state];
  const title = titleOf(desktop);
  return (
    <ItemRow data-panel-row="bot-desktop" icon={CornerDownRight} title={title} hint={[desktop.device?.name, where, desktop.inUse && t("vm.vps.stopFirst")].filter(Boolean).join(" · ")}>
      <span role="status" className={cn("shrink-0 text-[13px] leading-[18px]", STATE_TONES[word])}>{t(STATE_LABELS[word])}</span>
      {!desktop.orphaned && (desktop.state === "running" || desktop.state === "restarting") && (
        <button type="button" className="ui-button" disabled={on.acting !== null} title={t("vm.vps.restartTitle")} aria-label={t("vm.desktop.restartNamed", { name: title })} onClick={() => void on.restart(desktop)}>
          {t("vm.vps.restart")}
        </button>
      )}
      <button type="button" className="ui-button" disabled={on.acting !== null || desktop.inUse} aria-label={t("vm.desktop.removeNamed", { name: title })} onClick={() => void on.remove(desktop)}>
        {t("vm.vps.remove")}
      </button>
    </ItemRow>
  );
}
