import { Check } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import { useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import type { VoicesOfThePerson } from "../choose/BotVoice";
import { DashedPlus, HearOwnVoice, OwnVoiceMenu, whoSpeaksWith } from "./OwnVoiceRows";

const HEADINGS = 56, ROW = 52, GAP = 4, MOST_ROWS = 4;

export const ownVoicesHeight = ({ voices, canSpeak }: VoicesOfThePerson): number =>
  HEADINGS + (!canSpeak && voices.length > 0 ? ROW - GAP : (Math.min(MOST_ROWS, voices.length) + 1) * ROW - GAP);

const Heading = ({ children }: { children: string }) => <div className="flex h-7 shrink-0 items-center px-1 text-small text-ink-tertiary drawer:h-9 drawer:px-4 drawer:text-body">{children}</div>;

function Words({ name, line, isPicked }: { name: string; line: string; isPicked?: boolean }) {
  return (
    <>
      <span className="flex items-center gap-1.5 text-label font-medium text-ink drawer:text-[16px] drawer:leading-[22px]">
        <span className="min-w-0 truncate">{name}</span>
        {isPicked && <Check size={13} aria-hidden="true" className="shrink-0" />}
      </span>
      <span className="block truncate text-small text-ink-secondary drawer:text-body">{line}</span>
    </>
  );
}

const TILE = { wide: "h-12 gap-2.5 rounded-xl ps-2.5 pe-2", narrow: "h-14 gap-3 bg-menu px-4 first:rounded-t-[16px] last:rounded-b-[16px]" } as const;

export function OwnVoicesInTheGrid({ mine, model, value, isNarrow, saidInChat, onPick, onAdd }: {
  mine: VoicesOfThePerson;
  model: string;
  value: string | undefined;
  isNarrow: boolean;
  saidInChat: string | undefined;
  onPick(id: string): void;
  onAdd(): void;
}) {
  const { voices, canSpeak } = mine, { dispatch } = useStore();
  const tile = (isPicked = false) => cn("relative flex min-w-0 shrink-0 items-center", isNarrow ? TILE.narrow : cn(TILE.wide, isPicked ? "bg-ink/10" : "bg-ink/4 hover:bg-ink/7"));
  const buttons = isNarrow ? "card" : "row";
  const names = new Intl.ListFormat(activeLocale(), { type: "disjunction" }).format(voices.map(({ name }) => t("voice.own.quoted", { voice: name })));
  return (
    <>
      <Heading>{t("voice.own.title")}</Heading>
      <div data-voice-own-list="" className={cn("flex shrink-0 flex-col", isNarrow ? "gap-0.5 px-4" : "gap-1")}>
        {!canSpeak && voices.length > 0 ? (
          <div className={cn(tile(), "h-auto min-h-12 py-1.5")}>
            <span className="line-clamp-2 min-w-0 flex-1 text-pretty text-label text-ink drawer:line-clamp-none drawer:text-body">{t("voice.own.cantSpeak", { model, voices: names })}</span>
            <Button size="row" onClick={() => dispatch(openSettings("voice"))}>{t("voice.own.changeModel")}</Button>
          </div>
        ) : (
          <>
            {voices.length > 0 && (
              <RadioGroup label={t("voice.own.title")} chooses="on-press" value={value ?? null} onValueChange={onPick}
                className={cn("flex flex-col overflow-y-auto overscroll-contain [scrollbar-width:none]", isNarrow ? "max-h-[230px] gap-0.5" : "max-h-[204px] gap-1")}>
                {voices.map((voice) => {
                  const isPicked = voice.id === value;
                  return (
                    <div key={voice.id} data-voice={voice.id} className={cn(tile(isPicked), isNarrow && "last:rounded-b-none")}>
                      <RadioRow value={voice.id} onClick={() => { if (isPicked) onPick(voice.id); }} className="min-w-0 flex-1 after:absolute after:inset-0 after:rounded-xl"><Words name={voice.name} line={whoSpeaksWith(voice)} isPicked={isPicked && !isNarrow} /></RadioRow>
                      {isPicked && isNarrow && <Check size={20} aria-hidden="true" className="shrink-0 text-accent-text" />}
                      <span className="relative flex shrink-0 items-center gap-1">
                        <OwnVoiceMenu voice={voice} size={buttons} />
                        {saidInChat && <HearOwnVoice voice={{ id: voice.id, name: voice.name, saidInChat }} size={buttons} />}
                      </span>
                    </div>
                  );
                })}
              </RadioGroup>
            )}
            <Pressable look="row" data-voice-own-add="" onClick={onAdd} className={cn(tile(), "text-start", isNarrow && voices.length > 0 && "first:rounded-t-none")}>
              <DashedPlus small />
              <span className="min-w-0 flex-1"><Words name={t("voice.own.add")} line={t("voice.own.addHint")} /></span>
            </Pressable>
          </>
        )}
      </div>
      <Heading>{t("voice.own.readyMade", { model })}</Heading>
    </>
  );
}
