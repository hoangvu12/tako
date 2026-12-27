import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { useRereadOn } from "@/lib/list-changes";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/api";
import type { ComputerMay, ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";

const OFFLINE: ComputerUseView = { unavailable: "offline", may: null };
const OFFERED = ["always", "ask", "never"] as const satisfies readonly ComputerMay[];

export const computerMayOptions = (): Array<{ value: ComputerMay; label: string; hint: string }> =>
  OFFERED.map((may) => ({ value: may, label: t(`permissionComputers.${may}`), hint: t(`permissionComputers.${may}.hint`) }));

export function stateOfComputer(device: WireDevice, view: ComputerUseView | null): string {
  if (device.self) return t("permissionComputers.thisComputer");
  if (!device.online) return t("settings.devices.offline");
  return view?.unavailable === "older-version" ? t("permissionComputers.older") : t("settings.devices.online");
}

export function useComputerChoice(device: Pick<WireDevice, "id" | "online">): { view: ComputerUseView | null; change: (may: ComputerMay) => Promise<void>; error?: string } {
  const [asked, setView] = useState<ComputerUseView | null>(null);
  const [changes, setChanges] = useState(0);
  const [error, setError] = useState<string>();
  const { id, online } = device;
  useEffect(() => {
    if (!online) return;
    let live = true;
    void api<ComputerUseView>(`/api/computer-use/${id}`, { background: true }).then((next) => { if (live) setView(next); }, () => {});
    return () => { live = false; };
  }, [id, online, changes]);
  useRereadOn(["computer-permissions"], () => setChanges((n) => n + 1));
  const view = online ? asked : OFFLINE;
  async function change(may: ComputerMay) {
    if (!view) return;
    setError(undefined);
    setView({ ...view, may });
    try {
      setView(await api<ComputerUseView>(`/api/computer-use/${id}`, { method: "PUT", body: JSON.stringify({ may }) }));
    } catch (failure) {
      setView(view);
      setError(friendlyError(failure));
    }
  }
  return { view, change, error };
}
