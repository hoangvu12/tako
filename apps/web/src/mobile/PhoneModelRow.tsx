import { botAccentScope } from "@/lib/bot-accent";
import { ModelPicker } from "@/components/organisms/model-picker/ModelPicker";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { SheetPush } from "./SheetPush";

const ROW = "mobile-row flex min-h-[52px] w-full items-center gap-1.5 rounded-[inherit] px-4 py-2 text-left text-ink";

export function PhoneModelRow({ bot }: { bot: Bot }) {
  return (
    <ModelPicker
      bot={bot}
      threadId={bot.threadId}
      contained
      className="p-0!"
      label={<span className="block truncate text-[16px] font-medium text-ink">{t("botPanel.page.model")}</span>}
      asRow={{
        className: ROW,
        present: ({ open, close, content }) => (
          <SheetPush open={open} onClose={close} title={t("model.choose")} flush>
            <div {...botAccentScope(bot.color)} className="contents">{content}</div>
          </SheetPush>
        ),
      }}
    />
  );
}
