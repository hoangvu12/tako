import { useId, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent } from "react";
import { TAKO_BODY_IDS, TAKO_LOOK_GROUPS, type TakoBodyId, type TakoLookId } from "../../../../packages/shared/tako-looks";
import type { MascotFaceColor } from "../../../../packages/shared/bot-avatar";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { cn } from "@/lib/cn";
import type { MausColor } from "@/lib/mascot";
import { MausAvatar } from "./Avatar";

const TILE = 44;
const MARK = 28;
const ROOM_ABOVE = 12;
const BODY_TILE = 52;
const BODY_MARK = 36;
const TILE_CLASS = "relative cursor-pointer appearance-none rounded-[9px] border-0 bg-transparent p-0 outline-none transition-colors duration-[120ms] hover:bg-raised-hover focus-visible:shadow-[0_0_0_2px_var(--color-focus)] focus-visible:outline-none! disabled:cursor-default disabled:opacity-50";
const PICKED_CLASS = "bg-raised shadow-[0_0_0_1px_color-mix(in_srgb,var(--color-ink)_24%,transparent)]";

export const lookName = (id: TakoLookId) => upperFirst(id.replace(/-/g, " "));

export function LookGrid({ color, faceColor, selected, disabled, onPick, onPointerEnter, onFocus, onPointerLeave, onBlur }: {
  color: MausColor;
  faceColor?: MascotFaceColor | null;
  selected: TakoLookId | null;
  disabled?: boolean;
  onPick: (id: TakoLookId) => void;
  onPointerEnter?: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocus?: (event: ReactFocusEvent<HTMLElement>) => void;
  onPointerLeave?: () => void;
  onBlur?: () => void;
}) {
  const headingId = useId();
  return (
    <div
      role="group"
      aria-label={t("botPanel.avatar.item")}
      data-look-grid=""
      className="flex flex-col gap-1 self-stretch py-1.5"
      onPointerLeave={onPointerLeave}
      onBlur={onBlur}
    >
      {TAKO_LOOK_GROUPS.map(({ kind, looks }) => (
        <div key={kind} role="group" aria-labelledby={`${headingId}-${kind}`} data-look-group={kind}>
          <div id={`${headingId}-${kind}`} className="px-1 text-[12px] leading-4 text-ink-secondary">{t(`botPanel.avatar.lookGroup.${kind}`)}</div>
          <div className="grid grid-cols-7 justify-items-center gap-0.5">
            {looks.map((id) => (
              <button
                key={id}
                type="button"
                aria-label={t("botPanel.avatar.lookNamed", { name: lookName(id) })}
                aria-pressed={id === selected}
                disabled={disabled}
                onClick={() => onPick(id)}
                onPointerEnter={onPointerEnter}
                onFocus={onFocus}
                className={cn(TILE_CLASS, "w-full overflow-hidden", id === selected && PICKED_CLASS)}
                style={{ maxWidth: TILE, height: TILE }}
              >
                <span className="absolute left-1/2 -translate-x-1/2" style={{ top: ROOM_ABOVE }}>
                  <MausAvatar look={id} color={color} faceColor={faceColor} size={MARK} animated={false} trackPointer={false} />
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function BodyGrid({ color, faceColor, selected, disabled, onPick, onPointerEnter, onFocus, onPointerLeave, onBlur }: {
  color: MausColor;
  faceColor?: MascotFaceColor | null;
  selected: TakoBodyId | null;
  disabled?: boolean;
  onPick: (id: TakoBodyId) => void;
  onPointerEnter?: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocus?: (event: ReactFocusEvent<HTMLElement>) => void;
  onPointerLeave?: () => void;
  onBlur?: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={t("botPanel.avatar.body")}
      data-body-grid=""
      className="mx-auto grid w-full max-w-[322px] grid-cols-6 justify-items-center gap-0.5 py-1.5"
      onPointerLeave={onPointerLeave}
      onBlur={onBlur}
    >
      {TAKO_BODY_IDS.map((id) => (
        <button
          key={id}
          type="button"
          aria-label={t("botPanel.avatar.bodyNamed", { name: upperFirst(id) })}
          aria-pressed={id === selected}
          disabled={disabled}
          onClick={() => onPick(id)}
          onPointerEnter={onPointerEnter}
          onFocus={onFocus}
          className={cn(TILE_CLASS, "w-full", id === selected && PICKED_CLASS)}
          style={{ maxWidth: BODY_TILE, height: BODY_TILE }}
        >
          <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2">
            <MausAvatar body={id} color={color} faceColor={faceColor} size={BODY_MARK} animated={false} trackPointer={false} />
          </span>
        </button>
      ))}
    </div>
  );
}
