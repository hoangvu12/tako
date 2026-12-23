import type { PlaceSwatch } from "../../../desktop/place-look.mjs";
import { cn } from "@/lib/cn";
import { CLOUD_SWATCH_LABEL, CLOUD_SWATCH_ORDER, swatchFill } from "@/lib/cloud-extra";
import { t } from "@/lib/i18n";

/** The six swatches a place's colour is chosen from, as one radio group: arrow keys move the choice, Tab leaves it.
 * `value` null: none of them yet (the first one takes the focus). The plain swatch is None, an empty circle: no colour. */
export function SwatchRadios({ value, onChange, label }: {
  value: PlaceSwatch | null; onChange: (swatch: PlaceSwatch) => void; label: string;
}) {
  const focusable = value ?? CLOUD_SWATCH_ORDER[0];
  const plain = (option: PlaceSwatch) => option === "slate";
  return <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2.5">
    {CLOUD_SWATCH_ORDER.map((option) => <button key={option} type="button" role="radio" aria-checked={option === value}
      aria-label={t(plain(option) ? "placeLook.none" : CLOUD_SWATCH_LABEL[option])} title={t(plain(option) ? "placeLook.none" : CLOUD_SWATCH_LABEL[option])}
      data-swatch={option} onClick={() => onChange(option)}
      onKeyDown={(event) => {
        const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
        if (!delta) return;
        event.preventDefault();
        const next = CLOUD_SWATCH_ORDER[(CLOUD_SWATCH_ORDER.indexOf(option) + delta + CLOUD_SWATCH_ORDER.length) % CLOUD_SWATCH_ORDER.length]!;
        onChange(next);
        (event.currentTarget.parentElement?.querySelector(`[data-swatch="${next}"]`) as HTMLElement | null)?.focus();
      }}
      tabIndex={option === focusable ? 0 : -1}
      className={cn("grid size-8 place-items-center rounded-full border border-transparent transition-[box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        plain(option) && "text-ink/55",
        option === value && "ring-2 ring-transparent ring-offset-2 ring-offset-menu")}
      style={plain(option) ? undefined : { background: swatchFill(option) }}>
      {plain(option) && <span aria-hidden="true" className="h-[1.5px] w-[60%] -rotate-45 rounded-full bg-current" />}
    </button>)}
  </div>;
}
