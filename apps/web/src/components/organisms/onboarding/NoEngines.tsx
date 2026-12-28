import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { WindowDragStrip } from "@/components/organisms/app-frame/DesktopCapabilities";
import { t } from "@/lib/i18n";
import { AiCards } from "./AiCards";
import { ConnectAiDialog } from "./ConnectAi";
import { StepFrame } from "./FunnelSteps";
import { TakoPicture } from "@/components/molecules/TakoPicture";

export function NoEngines() {
  const [more, setMore] = useState(false);

  return (
    <main data-no-engines="" className="relative flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-app">
      <WindowDragStrip />
      <StepFrame art={<span className="place-mark flex"><TakoPicture look="laptop" state="working" size={84} /></span>} title={t("funnel.ai.title")} sub={t("funnel.ai.sub")} wide>
        <AiCards tested={null} onMore={() => setMore(true)} />
      </StepFrame>
      <WindowPresence>{more && <ConnectAiDialog key="connect-ai" tested={null} directory onClose={() => setMore(false)} />}</WindowPresence>
    </main>
  );
}
