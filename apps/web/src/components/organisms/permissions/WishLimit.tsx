import { FoldedWords } from "@/components/molecules/Fold";
import { rowHintCls } from "@/components/molecules/Row";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { wishIn } from "@/lib/permission-settings";

const FOLDS_FROM_CHARS = 140;

export function WishLimit({ limit }: { limit: ReturnType<typeof wishIn>["limit"] }) {
  if (!limit) return null;
  return (
    <div className="min-w-0 basis-full in-[.tako-mobile]:pb-2">
      {limit.sentence.length < FOLDS_FROM_CHARS
        ? <p dir="auto" className={rowHintCls}>{limit.sentence}</p>
        : <FoldedWords label={t("permRules.asSaid")}><p dir="auto" className={cn(rowHintCls, "pt-1")}>{limit.words}</p></FoldedWords>}
    </div>
  );
}
