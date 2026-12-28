import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { Download, Mail, Mic, Smartphone, Sparkles, type GlyphIcon } from "@/icons";

import { INTRO_CHIPS, type IntroChip } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import { phonePairingSettingsAction } from "@/lib/phone-pairing";
import type { LocaleKey } from "@/locales";
import { useStore, type Action } from "@/state/store";
import { ConnectAiDialog } from "./ConnectAi";
import { useWelcomeAi } from "./welcome-ai";
import { Button } from "@/components/atoms/Button";

export type SetupChip = IntroChip | "voice";

export function withVoiceChipShown(chips: readonly IntroChip[], voiceMissing: boolean): SetupChip[] {
  if (!voiceMissing) return [...chips];
  return [...chips.slice(0, INTRO_CHIPS - 1), "voice", ...chips.slice(INTRO_CHIPS - 1)];
}

const CHIPS: Record<SetupChip, { label: LocaleKey; icon: GlyphIcon }> = {
  ai: { label: "helperIntro.chip.ai", icon: Sparkles },
  voice: { label: "voice.setup.chip", icon: Mic },
  apps: { label: "helperIntro.chip.mail", icon: Mail },
  import: { label: "settings.import.rowTitle", icon: Download },
  phone: { label: "helperIntro.chip.phone", icon: Smartphone },
};

export function chipAction(chip: Exclude<SetupChip, "ai">): Action {
  switch (chip) {
    case "voice": return openSettings("voice");
    case "apps": return { type: "togglePlugins", open: true, surface: "apps" };
    case "import": return { type: "toggleAppSettings", open: true, section: "import" };
    case "phone": return phonePairingSettingsAction();
  }
}

function IntroConnectAi({ onClose }: { onClose: () => void }) {
  const { state } = useStore();
  return <ConnectAiDialog tested={useWelcomeAi(state.instances)} onClose={onClose} />;
}

export function IntroChips({ chips }: { chips: readonly SetupChip[] }) {
  const { dispatch } = useStore();
  const [connecting, setConnecting] = useState(false);
  const shown = chips.slice(0, INTRO_CHIPS);
  const tap = (chip: SetupChip) => {
    if (chip === "ai") return setConnecting(true);
    dispatch(chipAction(chip));
  };
  return (
    <>
      {shown.length > 0 && (
        <div role="group" aria-label={t("helperIntro.setup")} data-helper-setup="" className="animate-msg-in mt-1 flex max-w-full flex-wrap gap-2">
          {shown.map((chip) => {
            const { label, icon: Icon } = CHIPS[chip];
            return (
              <Button icon={<Icon />} key={chip} data-helper-step={chip} onClick={() => tap(chip)}>
                {t(label)}
              </Button>
            );
          })}
        </div>
      )}
      <WindowPresence>{connecting && <IntroConnectAi key="connect-ai" onClose={() => setConnecting(false)} />}</WindowPresence>
    </>
  );
}
