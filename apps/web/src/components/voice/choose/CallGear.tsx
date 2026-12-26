import type { CallLink } from "@/lib/call/link";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import { useStore, type Bot } from "@/state/store";
import { SettingsSelect } from "../../SettingsSelect";
import { BotSpeed, languageOptions, useBotVoice } from "./BotVoice";
import { serviceName } from "./services";
import { VoiceGrid } from "./VoiceGrid";

const LINE = "flex h-9 items-center gap-3 px-1 text-[13px] leading-[18px]";

export function CallGear({ bot, link }: { bot: Bot; link: CallLink }) {
  const { dispatch } = useStore();
  const voice = useBotVoice(bot);
  if (!voice) return null;
  return (
    <div data-call-gear="" className="flex w-[412px] max-w-full flex-col gap-1 text-ink">
      <div className={cn(LINE, "h-12")}>
        <span className="shrink-0 text-ink-secondary">{t("voice.bot.speed")}</span>
        <BotSpeed bot={bot} voice={voice} onChange={(speed) => link.change({ speed })} className="min-w-0 flex-1" />
      </div>
      {voice.own && <VoiceGrid voices={voice.own.offered} value={voice.own.inUse.id} columns={2} height={276} onPick={(next) => link.change({ voice: next.id })} />}
      <hr className="m-0 my-1 border-0 border-t border-edge" />
      <div className={LINE}>
        <span className="min-w-0 flex-1 text-ink-secondary">{t("voice.bot.language")}</span>
        <SettingsSelect data-settings-select="call-language" aria-label={t("voice.bot.language")} value={voice.language} options={languageOptions()}
          onChange={(event) => link.change({ language: event.target.value })} />
      </div>
      <div className={LINE}>
        <span className="min-w-0 flex-1 text-ink-secondary">{t("voice.settings.onTheLine")}</span>
        <span className="min-w-0 truncate">{serviceName(voice.service)}</span>
        <button type="button" data-call-gear-settings="" onClick={() => dispatch(openSettings("voice"))}
          className="shrink-0 cursor-pointer rounded text-accent-text underline-offset-2 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
          {t("voice.settings.changeInSettings")}
        </button>
      </div>
    </div>
  );
}
