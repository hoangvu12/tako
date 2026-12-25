import { useState } from "react";
import { WindowDragStrip } from "@/components/DesktopCapabilities";
import { t } from "@/lib/i18n";
import { AiCards } from "./onboarding/AiCards";
import { ConnectAiDialog } from "./onboarding/ConnectAi";
import { StepFrame } from "./onboarding/FunnelSteps";
import { TakoPicture } from "./ui/TakoPicture";

export function NoEngines() {
  const [more, setMore] = useState(false);

  return (
    <main data-no-engines="" className="relative flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-app">
      <WindowDragStrip />
      <StepFrame art={<span className="place-mark flex"><TakoPicture look="laptop" state="working" size={84} /></span>} title={t("funnel.ai.title")} sub={t("funnel.ai.sub")} wide>
        <AiCards tested={null} onMore={() => setMore(true)} />
      </StepFrame>
      {more && <ConnectAiDialog tested={null} directory onClose={() => setMore(false)} />}
    </main>
  );
}
