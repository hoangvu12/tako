import { ModelPicker } from "@/components/organisms/model-picker/ModelPicker";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const ROW = "mobile-row flex min-h-[52px] w-full items-center gap-1.5 rounded-[inherit] px-4 py-2 text-left text-ink";

export function PhoneModelRow({ bot }: { bot: Bot }) {
  return (
    <ModelPicker
      bot={bot}
      threadId={bot.threadId}
      label={<span className="min-w-0 flex-1 truncate text-[16px] font-medium text-ink">{t("botPanel.page.model")}</span>}
      asRow={{ className: ROW }}
    />
  );
}
