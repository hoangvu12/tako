import { useState } from "react";
import { useComputers } from "@/lib/computers";
import { t } from "@/lib/i18n";
import type { Place } from "@/lib/place";
import { useOtherDevice } from "@/lib/other-device";
import { placeHasIssue } from "@/lib/place-view";
import { usePlaceViews } from "@/lib/use-place-views";
import { useStore, type Bot } from "@/state/store";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { LocalComputerAutoWarning } from "../LocalComputerAutoWarning";
import type { BotPatch, useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";

type Derived = ReturnType<typeof useBotSettingsDerived>;
type ComputerChoice = `computer:${string}`;
export type PlaceChoice = "auto" | Place | "off" | ComputerChoice;
const isComputerChoice = (value: PlaceChoice): value is ComputerChoice => value.startsWith("computer:");

interface PlaceOption {
  value: PlaceChoice;
  label: string;
  hint?: string;
  disabled?: boolean;
}

const PANEL_PLACE_LABEL = { cloud: "botPanel.place.cloud", vm: "botPanel.place.vm", browser: "botPanel.place.browser" } as const;

export function usePlaceChoices(bot: Bot) {
  const { state } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const platform = capabilities.host?.platform ?? "other";
  const device = useOtherDevice();
  const placeViews = usePlaceViews(bot);
  const [computers] = useComputers();
  const onComputer = bot.computer === "cloud" ? computers?.find((computer) => computer.alias === bot.vpsAlias) : undefined;
  const thisComputerGone = bot.computer === "local" && !placeViews.local.offered;
  const current: PlaceChoice = onComputer ? `computer:${onComputer.id}` : thisComputerGone ? "auto" : bot.computer ?? "auto";
  const myChrome = state.config?.browserEngine?.myChrome === true
    && (state.config?.browserProfiles ?? []).some((profile) => profile.id === bot.browserProfile && profile.browser === "chrome");
  const placeLabel = (place: Place) => (place === "browser" && myChrome ? t("botPanel.ui.settingsProfilesMyChrome")
    : place === "local" ? device?.name ?? t(platform === "darwin" ? "botPanel.place.thisMac" : platform === "win32" ? "botPanel.place.thisPc" : "botPanel.place.thisComputer") : t(PANEL_PLACE_LABEL[place]));
  const choice = (place: Place): PlaceOption => {
    const { view, reachable } = placeViews[place];
    return { value: place, label: placeLabel(place), disabled: !reachable, hint: !reachable || placeHasIssue(view) ? view.line : undefined };
  };
  const options: PlaceOption[] = [
    { value: "auto", label: t("botPanel.ui.computerSimpleDestLetItChoose") },
    ...(placeViews.local.offered ? [choice("local")] : []),
    ...(placeViews.browser.offered || current === "browser" ? [choice("browser")] : []),
    ...(placeViews.cloud.offered && (!computers?.length || state.config?.vps?.configured || current === "cloud") ? [choice("cloud")] : []),
    ...(placeViews.cloud.offered ? (computers ?? []).map((computer): PlaceOption => ({ value: `computer:${computer.id}`, label: computer.name, hint: computer.address })) : []),
    ...(placeViews.vm.offered || current === "vm" ? [choice("vm")] : []),
    { value: "off", label: t("botPanel.place.off") },
  ];
  const liveSurface = bot.tasks?.find((task) => task.threadId === bot.threadId)?.surface;
  const usingNow = liveSurface && liveSurface !== current ? placeLabel(liveSurface) : null;
  const currentLabel = options.find((option) => option.value === current)?.label
    ?? onComputer?.name ?? (bot.computer && bot.computer !== "off" ? placeLabel(bot.computer) : undefined);
  return { options, current, currentLabel, usingNow, liveSurface, computers, thisComputerGone };
}

export function usePlacePicker(bot: Bot, derived: Derived) {
  const { dispatch } = useStore();
  const choices = usePlaceChoices(bot);
  const { current, computers, thisComputerGone } = choices;
  const [localAutoWarning, setLocalAutoWarning] = useState<{ botId: string; patch: BotPatch } | null>(null);
  const { patch, approvalMode } = derived;
  const choosePlace = (value: PlaceChoice) => {
    if (value === current && !thisComputerGone) return;
    if (isComputerChoice(value)) {
      const computer = computers?.find((one) => value === `computer:${one.id}`);
      if (computer) patch({ computer: "cloud", vpsAlias: computer.alias });
      return;
    }
    if (value === "local" && approvalMode === "auto") {
      setLocalAutoWarning({ botId: bot.id, patch: { computer: "local", acknowledgeLocalAuto: true } });
      return;
    }
    patch(value === "browser" ? { computer: "browser", browser: true } : { computer: value === "auto" ? null : value });
  };
  const warning = (
    <LocalComputerAutoWarning
      open={localAutoWarning !== null}
      onCancel={() => setLocalAutoWarning(null)}
      onConfirm={() => {
        const target = localAutoWarning;
        setLocalAutoWarning(null);
        if (!target) return;
        dispatch({ type: "updateBot", botId: target.botId, patch: target.patch });
      }}
    />
  );
  return { ...choices, choosePlace, warning };
}
