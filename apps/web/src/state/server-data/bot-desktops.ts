import { t } from "@/lib/i18n";
import type { DeviceName, MissingDevices } from "../../../../../packages/shared/device-link";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

export interface BotDesktop {
  name: string;
  state: "created" | "restarting" | "running" | "removing" | "paused" | "exited" | "dead" | "unknown";
  vpsAlias: string;
  ownerName: string | null;
  orphaned: boolean;
  inUse: boolean;
  device?: DeviceName;
}

export interface BotDesktopsView extends MissingDevices {
  configured: boolean;
  available: boolean;
  problem: string | null;
  instances: BotDesktop[];
}

const PATH = "/api/computers/vps";
const A_WORKING_BOT_AND_A_STOP_BY_HAND_SEND_NO_EVENT_MS = 60_000;

const DESKTOPS: Read<BotDesktopsView> = {
  path: PATH,
  due: { on: ["bot-desktops", "computers", "computer-control"], afterMs: A_WORKING_BOT_AND_A_STOP_BY_HAND_SEND_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as BotDesktopsView, "instances"),
};

export const useBotDesktops = (): Shown<BotDesktopsView> => useRead(DESKTOPS);

type Doing = "restarting" | "removing";

export interface DesktopSaves {
  doing(desktop: BotDesktop): Doing | undefined;
  notDone(desktop: BotDesktop): string | undefined;
  restart(desktop: BotDesktop): Promise<boolean>;
  remove(desktop: BotDesktop): Promise<boolean>;
}

export function useDesktopSaves(): DesktopSaves {
  const restarts = useChanges(DESKTOPS, "bot-desktops", t("vm.vpsRestartError"));
  const removals = useChanges(DESKTOPS, "bot-desktops", t("vm.vpsRemoveError"));
  const restarting = ({ name }: BotDesktop) => `${name} restarting`, removing = ({ name }: BotDesktop) => `${name} removing`;
  const at = ({ name }: BotDesktop) => `${PATH}/${encodeURIComponent(name)}`;
  return {
    doing: (desktop) => (restarts.busy(restarting(desktop)) ? "restarting" : removals.busy(removing(desktop)) ? "removing" : undefined),
    notDone: (desktop) => removals.failed(removing(desktop)) ?? restarts.failed(restarting(desktop)),
    restart: (desktop) => restarts.save({ of: restarting(desktop), path: `${at(desktop)}/restart`, method: "POST", body: {} }),
    remove: (desktop) => removals.save({ of: removing(desktop), path: `${at(desktop)}/remove`, method: "POST", body: { confirmName: desktop.name, alias: desktop.vpsAlias } }),
  };
}
