import { useComputers } from "@/lib/computers";
import { hasWatchableScreen, useDevices } from "@/lib/devices";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { SelectPillOption } from "../ui/SelectPill";

export const ALL_COMPUTERS = "all";

export function useComputerChoices({ computer: chosen = ALL_COMPUTERS }: Pick<Bot, "computer">) {
  const devices = useDevices()?.devices, [connected] = useComputers();
  const computers = [...devices?.filter(hasWatchableScreen) ?? [], ...connected ?? []].map(({ id, name }) => ({ value: id, label: name }));
  if (chosen !== ALL_COMPUTERS && chosen !== "off" && !computers.some(({ value }) => value === chosen)) {
    const removed = devices && connected ? t("botPanel.useComputer.removed") : "";
    computers.push({ value: chosen, label: devices?.find(({ id }) => id === chosen)?.name ?? removed });
  }
  const options: SelectPillOption<string>[] = [
    { value: "off", label: t("place.off") },
    { value: ALL_COMPUTERS, label: t("botPanel.useComputer.all") },
    ...computers.map((computer, index) => ({ ...computer, separated: index === 0 })),
  ];
  return { options, chosen, chosenLabel: options.find(({ value }) => value === chosen)!.label };
}
