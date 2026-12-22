import { Crosshair, X } from "../../icons";
import { t } from "@/lib/i18n";
import { removePointedChips, usePointedChips, type PointedChip } from "@/lib/pointed-chips";
import { pointedLabel } from "../../../../../packages/shared/app-frame/point";
import { isDesignPick } from "../../../../../packages/shared/design/pick";
import { pickInWords, pickLabel } from "../designs/picks";

function wordsOf(chip: PointedChip): { part: string; label: string; beside: string; title: string } {
  if (isDesignPick(chip)) {
    const { what, where } = pickLabel(chip);
    return { part: chip.node, label: what, beside: where, title: pickInWords(chip) };
  }
  return { part: chip.selector, label: pointedLabel(chip) ?? t("chat.preview.pointedPart"), beside: `<${chip.tag}>`, title: `${chip.title} · <${chip.tag}> ${chip.selector}` };
}

/** The parts of a page or Design the person pointed at, waiting to go with their next message. */
export function PointedChips({ threadId }: { threadId: string }) {
  const chips = usePointedChips(threadId);
  if (!chips.length) return null;
  return (
    <div data-pointed-chips className="mb-2 flex flex-wrap gap-1.5">
      {chips.map((chip) => {
        const { part, label, beside, title } = wordsOf(chip);
        return (
          <span key={chip.id} data-pointed-chip={part} title={title}
            className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-ink/[0.06] ps-2.5 pe-1 text-[13px] text-ink-secondary">
            <Crosshair size={13} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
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
