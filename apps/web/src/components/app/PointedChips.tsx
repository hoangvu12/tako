import { Crosshair, X } from "../../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { removePointedChips, usePointedChips, type PointedChip } from "@/lib/pointed-chips";
import { numbersOf, pointedLabel } from "../../../../../packages/shared/app-frame/point";
import { isDesignPick } from "../../../../../packages/shared/design/pick";
import { pickInWords, pickLabel } from "../designs/picks";

function wordsOf(chip: PointedChip): { part: string; label: string; beside: string; title: string } {
  if (isDesignPick(chip)) {
    const { what, where } = pickLabel(chip);
    return { part: chip.node, label: what, beside: where, title: pickInWords(chip) };
  }
  return { part: chip.selector, label: pointedLabel(chip) ?? t("chat.preview.pointedPart"), beside: `<${chip.tag}>`, title: `${chip.title} · <${chip.tag}> ${chip.selector}` };
}

export const fadesUnless = (isShown: boolean) => cn("transition-[opacity,visibility] duration-150 ease-out motion-reduce:transition-none", !isShown && "invisible opacity-0");

function NumberOrCrosshair({ number }: { number: number | null }) {
  return (
    <span className="grid size-4 shrink-0 place-items-center *:col-start-1 *:row-start-1">
      <Crosshair size={13} aria-hidden="true" className={cn("text-ink-tertiary", fadesUnless(number === null))} />
      <span className={cn("grid size-4 place-items-center rounded-full bg-accent text-[11px] font-semibold leading-none tabular-nums text-accent-ink", fadesUnless(number !== null))}>{number ?? 1}</span>
    </span>
  );
}

/** The parts of a page or Design the person pointed at, waiting to go with their next message. */
export function PointedChips({ threadId }: { threadId: string }) {
  const chips = usePointedChips(threadId);
  if (!chips.length) return null;
  const numbers = numbersOf(chips);
  return (
    <div data-pointed-chips className="mb-2 flex flex-wrap gap-1.5">
      {chips.map((chip, index) => {
        const { part, label, beside, title } = wordsOf(chip);
        return (
          <span key={chip.id} data-pointed-chip={part} title={title}
            className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-ink/[0.06] ps-2 pe-1 text-[13px] text-ink-secondary">
            <NumberOrCrosshair number={numbers[index]!} />
            <bdi dir="auto" className="min-w-0 truncate">{label}</bdi>
            {beside && <bdi dir="auto" className="max-w-32 shrink-0 truncate text-[12px] text-ink-tertiary">{beside}</bdi>}
            <button type="button" aria-label={t("chat.preview.removePoint", { label })}
              onMouseDown={(event) => event.preventDefault()} onClick={() => removePointedChips(threadId, ({ id }) => id === chip.id)}
              className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-ink/[0.08] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
              <X size={12} />
            </button>
          </span>
        );
      })}
    </div>
  );
}
