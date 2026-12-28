import { useState } from "react";
import { Zap } from "@/icons";
import type { EffortLevel } from "../../../../../../packages/shared/wire";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { IconButton } from "@/components/atoms/IconButton";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Slider } from "@/components/atoms/Slider";

export type PickerThinking =
  | { kind: "levels"; levels: readonly EffortLevel[]; current?: EffortLevel; onPick: (level: EffortLevel | undefined) => void }
  | { kind: "variants"; options: ReadonlyArray<{ id: string; label: string }>; current?: string; unlisted?: string; locked?: boolean; onPick: (variant: string | undefined) => void }
  | { kind: "none" };

export interface PickerFast {
  on: boolean;
  cost?: "usage-credits" | "plan-faster";
  notForAllBots?: boolean;
  onToggle: () => void;
}

export function effortLabel(level: EffortLevel): string {
  return t(`model.effort.${level}` as Parameters<typeof t>[0]);
}

const CONTROL = "flex h-7 items-center px-2 touch:h-9";
const STOPS_WITHOUT_LEVELS = [0, 1, 2, 3, 4, 5];
const SESSION = "";

function Head({ name, note, dim, fast }: { name: string; note?: string; dim?: boolean; fast?: PickerFast }) {
  const said = fast?.on ? t(fast.notForAllBots ? "model.picker.fastModeThisBot" : "model.picker.fastMode") : note;
  const fastHint = fast?.cost === "usage-credits" ? t("model.picker.fastModeCredits") : fast?.cost === "plan-faster" ? t("model.picker.fastModePlan") : t("model.picker.fastModeMayCost");
  return (
    <div className="flex h-[38px] items-center pe-1 ps-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex gap-2 text-[12px] leading-4 text-ink-tertiary">
          <span className="shrink-0 font-medium">{t("botSettings.simple.thinking")}</span>
          {fast && <span data-picker-fast-cost="" aria-hidden="true" className="ms-auto min-w-0 truncate pe-1.5">{fastHint}</span>}
        </span>
        <span data-picker-thinking-name="" className={cn("truncate", dim ? "text-ink-tertiary" : "font-medium text-ink")}>
          {name}{said && <span className="font-normal text-ink-tertiary"> · {said}</span>}
        </span>
      </span>
      <span data-picker-fast-place="" className="flex size-6 shrink-0">
        {fast && (
          <IconButton square size="tight" data-picker-fast="" pressed={fast.on} label={fastHint} onClick={fast.onToggle}>
            <Zap size={16} fill={fast.on ? "currentColor" : "none"} className={cn(fast.on && "text-accent-text")} />
          </IconButton>
        )}
      </span>
    </div>
  );
}

function Levels({ thinking, fast }: { thinking: Extract<PickerThinking, { kind: "levels" }>; fast?: PickerFast }) {
  const stops: Array<EffortLevel | undefined> = [undefined, ...thinking.levels];
  const saved = Math.max(0, stops.indexOf(thinking.current));
  const [dragged, setDragged] = useState<number | null>(null);
  const at = dragged ?? saved;
  const level = stops[at];
  const name = level ? effortLabel(level) : t("model.effort.default");
  return (
    <>
      <Head name={name} note={level ? undefined : t("model.picker.thinkingDefaultNote")} fast={fast} />
      <div className={CONTROL}>
        <Slider className="flex-1" max={stops.length - 1} value={at} dots={stops.map((_, index) => index)}
          fill={at === 0 ? "none" : "from-start"} label={t("botSettings.simple.thinking")}
          valueText={(stop) => stops[stop] ? effortLabel(stops[stop]) : `${t("model.effort.default")} · ${t("model.picker.thinkingDefaultNote")}`}
          onValueChange={(stop) => setDragged(stop === saved ? null : stop)}
          onRelease={(stop) => {
            if (stop !== saved) thinking.onPick(stops[stop]);
            setDragged(null);
          }} />
      </div>
    </>
  );
}

function Variants({ thinking, fast }: { thinking: Extract<PickerThinking, { kind: "variants" }>; fast?: PickerFast }) {
  const session = t("model.picker.variantSession");
  const picked = thinking.options.find((option) => option.id === thinking.current);
  return (
    <>
      <Head name={thinking.current === undefined ? session : picked?.label ?? thinking.current} note={thinking.unlisted} fast={fast} />
      <div data-picker-variants="" className={cn(CONTROL, "min-w-0 px-0.5")}>
        <SegmentedControl label={t("model.variant.label")} width="equal" className="flex-1" disabled={thinking.locked}
          value={thinking.current === undefined ? SESSION : picked ? picked.id : null}
          onValueChange={(id) => thinking.onPick(id === SESSION ? undefined : id)}
          options={[{ value: SESSION, label: session, hint: t("model.variant.clearHint") }, ...thinking.options.map((option) => ({ value: option.id, label: option.label, hint: option.label }))]} />
      </div>
    </>
  );
}

export function PickerThinkingPart({ thinking, fast }: { thinking: PickerThinking; fast?: PickerFast }) {
  return (
    <div data-picker-thinking={thinking.kind} className="flex flex-col pt-0.5">
      {thinking.kind === "levels" ? <Levels thinking={thinking} fast={fast} /> : thinking.kind === "variants" ? <Variants thinking={thinking} fast={fast} /> : (
        <>
          <Head name={t("model.picker.thinkingNone")} dim fast={fast} />
          <div className={CONTROL}>
            <Slider className="flex-1" disabled max={STOPS_WITHOUT_LEVELS.length - 1} value={0} dots={STOPS_WITHOUT_LEVELS}
              label={t("botSettings.simple.thinking")} valueText={() => t("model.picker.thinkingNone")} onValueChange={() => {}} />
          </div>
        </>
      )}
    </div>
  );
}
