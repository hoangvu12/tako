import type { ComponentType } from "react";

import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { useStore, type Bot } from "@/state/store";
import { Gone } from "@/components/molecules/EmptyNote";

export function MainBotTab({ Page }: { Page: ComponentType<{ bot: Bot }> }) {
  const { state } = useStore();
  const bot = useMainBot();
  if (!bot) return state.hydrated && <Gone>{t("checkIn.noMainBot")}</Gone>;
  return (
    <div className="min-w-0 flex-1 overflow-y-auto pb-6 pe-6 ps-3.5 pt-5 max-md:pe-3.5">
      <Page bot={bot} />
    </div>
  );
}
