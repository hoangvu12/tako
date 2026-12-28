import { useId, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent } from "react";
import { TAKO_BODY_IDS, TAKO_LOOK_GROUPS, type TakoBodyId, type TakoLookId } from "../../../../../../packages/shared/tako-looks";
import type { MascotFaceColor } from "../../../../../../packages/shared/bot-avatar";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { cn } from "@/lib/cn";
import type { TakoColor } from "@/lib/mascot";
import { Pressable } from "@/components/atoms/Pressable";
import { TakoAvatar } from "@/components/atoms/Avatar";

const MARK = 28;
const BODY_MARK = 36;
const TILE_CLASS = "relative w-full rounded-square transition-colors duration-fast ready:hover:bg-raised-hover";
const PICKED_CLASS = "bg-raised shadow-[0_0_0_1px_color-mix(in_srgb,var(--color-ink)_24%,transparent)]";

export const lookName = (id: TakoLookId) => upperFirst(id.replace(/-/g, " "));

interface GridProps<Id> {
  color: TakoColor;
  faceColor?: MascotFaceColor | null;
  selected: Id | null;
  onPick: (id: Id) => void;
  onPointerEnter?: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocus?: (event: ReactFocusEvent<HTMLElement>) => void;
  onPointerLeave?: () => void;
  onBlur?: () => void;
}

export function LookGrid({ color, faceColor, selected, onPick, onPointerEnter, onFocus, onPointerLeave, onBlur }: GridProps<TakoLookId>) {
  const headingId = useId();
  return (
    <div
      role="group"
      aria-label={t("botPanel.avatar.item")}
      data-look-grid=""
      className="flex flex-col gap-4 self-stretch py-1.5"
      onPointerLeave={onPointerLeave}
      onBlur={onBlur}
    >
      {TAKO_LOOK_GROUPS.map(({ kind, looks }) => (
        <div key={kind} role="group" className="flex flex-col gap-1" aria-labelledby={`${headingId}-${kind}`} data-look-group={kind}>
          <div id={`${headingId}-${kind}`} className="px-1 text-small text-ink-secondary drawer:px-[11px]">{t(`botPanel.avatar.lookGroup.${kind}`)}</div>
          <div className="grid grid-cols-7 justify-items-center gap-0.5">
            {looks.map((id) => (
              <Pressable
                key={id}
                aria-label={t("botPanel.avatar.lookNamed", { name: lookName(id) })}
                aria-pressed={id === selected}
                onClick={() => onPick(id)}
                onPointerEnter={onPointerEnter}
                onFocus={onFocus} className={cn(TILE_CLASS, "h-11 max-w-11 overflow-hidden", id === selected && PICKED_CLASS)}>
                <span className="absolute left-1/2 top-3 -translate-x-1/2">
                  <TakoAvatar look={id} color={color} faceColor={faceColor} size={MARK} animated={false} trackPointer={false} />
                </span>
              </Pressable>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function BodyGrid({ color, faceColor, selected, onPick, onPointerEnter, onFocus, onPointerLeave, onBlur }: GridProps<TakoBodyId>) {
  return (
    <div
      role="group"
      aria-label={t("botPanel.avatar.body")}
      data-body-grid=""
      className="mx-auto grid w-full max-w-[322px] grid-cols-6 justify-items-center gap-0.5 py-1.5 drawer:max-w-none"
      onPointerLeave={onPointerLeave}
      onBlur={onBlur}
    >
      {TAKO_BODY_IDS.map((id) => (
        <Pressable
          key={id}
          aria-label={t("botPanel.avatar.bodyNamed", { name: upperFirst(id) })}
          aria-pressed={id === selected}
          onClick={() => onPick(id)}
          onPointerEnter={onPointerEnter}
          onFocus={onFocus} className={cn(TILE_CLASS, "h-13 max-w-13", id === selected && PICKED_CLASS)}>
          <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2">
            <TakoAvatar body={id} color={color} faceColor={faceColor} size={BODY_MARK} animated={false} trackPointer={false} />
          </span>
        </Pressable>
      ))}
    </div>
  );
}
