import { useSyncExternalStore } from "react";

import type { CallLink } from "@/lib/call/link";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import { useStore, type Bot } from "@/state/store";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";
import { anotherVoiceSpeaks, BotSpeed, languageOptions, ReadVoicesAgain, useBotVoice, voiceHint } from "./BotVoice";
import { serviceName } from "./services";
import { VoiceGrid } from "./VoiceGrid";

const LINE = "flex h-9 items-center gap-3 px-1 text-[13px] leading-[18px]";
const NOTE = "m-0 px-1 text-[12px] leading-4 text-ink-secondary";
const NEXT_CALL_ROOM = 20;
const WHO_SPEAKS_ROOM = 36;
const GRID_AND_NOTES_HEIGHT = 276;

export function CallGear({ bot, link }: { bot: Bot; link: CallLink }) {
  const { dispatch } = useStore();
  const voice = useBotVoice(bot);
  const { pickWaits, service, presetName } = useSyncExternalStore(link.subscribe, link.view);
  if (!voice) return null;
  const onTheLine = presetName ?? serviceName(service ?? voice.service);
  const { own } = voice, offers = own !== null && typeof own === "object" ? own : null;
  const saysWhoSpeaks = offers !== null && anotherVoiceSpeaks(offers);
  const gridHeight = GRID_AND_NOTES_HEIGHT - (pickWaits ? NEXT_CALL_ROOM : 0) - (saysWhoSpeaks ? WHO_SPEAKS_ROOM : 0);
  return (
    <div data-call-gear="" className="flex w-[412px] max-w-full flex-col gap-1 text-ink">
      <div className={cn(LINE, "h-12")}>
        <span className="shrink-0 text-ink-secondary">{t("voice.bot.speed")}</span>
        <BotSpeed bot={bot} voice={voice} onChange={(speed) => link.change({ speed })} className="min-w-0 flex-1" />
      </div>
      {typeof own === "string" && (
        <div role="status" style={{ height: gridHeight }} className="flex flex-col items-center justify-center gap-2 text-[13px] leading-[18px] text-ink-secondary">
          {voiceHint(voice)}
          {own === "failed" && <ReadVoicesAgain onPress={voice.readAgain} />}
        </div>
      )}
      {offers && <VoiceGrid voices={offers.offered} value={offers.inUse?.id} columns={2} height={gridHeight} onPick={(next) => link.change(offers.patchFor(next))} />}
      {saysWhoSpeaks && <p data-voice-now="" className={cn(NOTE, "line-clamp-2 h-8")}>{voiceHint(voice)}</p>}
      {pickWaits && <p data-voice-next-call="" className={NOTE}>{t("call.gear.nextCall")}</p>}
      <hr className="m-0 my-1 border-0 border-t border-edge" />
      <div className={LINE}>
        <span className="min-w-0 flex-1 text-ink-secondary">{t("voice.bot.language")}</span>
        <SettingsSelect data-settings-select="call-language" aria-label={t("voice.bot.language")} value={voice.language} options={languageOptions()}
          onChange={(event) => link.change({ language: event.target.value })} />
      </div>
      <div className={LINE}>
        <span className="shrink-0 text-ink-secondary">{t("voice.settings.onTheLine")}</span>
        <span data-call-on-the-line="" title={onTheLine} className="min-w-0 flex-1 truncate text-end">{onTheLine}</span>
        <button type="button" data-call-gear-settings="" onClick={() => dispatch(openSettings("voice"))}
          className="shrink-0 cursor-pointer rounded text-accent-text underline-offset-2 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
          {t("voice.settings.changeInSettings")}
        </button>
      </div>
    </div>
  );
}
