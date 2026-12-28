import { useId } from "react";

import { lastWhen } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useKeptAnswer, useKeptChoices, useKeptValues, useKeptVersions } from "@/state/server-data/kept-values";
import { LoadFailed } from "@/components/molecules/LoadFailed";
import { HintOrError, rowCls, rowEndCls, RowMark } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { Button } from "@/components/atoms/Button";

interface Kept { ids: readonly string[]; from: string; at: number; value?: string; ownKey?: boolean }

function keptWords({ from: device, at, value, ownKey }: Kept): string {
  const date = at ? lastWhen(at) : "";
  if (ownKey) return date ? t("kept.key", { device, date }) : t("kept.key.undated", { device });
  if (value === undefined) return date ? t("kept.version", { device, date }) : t("kept.version.undated", { device });
  return date ? t("kept.value", { device, date, value }) : t("kept.value.undated", { device, value });
}

function KeptRow({ label, underMark, insideRow, ...kept }: Kept & { label?: string; underMark?: boolean; insideRow?: boolean }) {
  const id = useId();
  const { busy, problem, answer } = useKeptAnswer(kept.ids);
  const words = <span className="line-clamp-2 wrap-break-word">{[label, keptWords(kept)].filter(Boolean).join(" · ")}</span>;
  return (
    <div data-kept-value="" className={cn(rowCls, "flex-wrap", insideRow && "min-h-0! px-0! pt-1! pb-0!")}>
      {underMark && <RowMark>{null}</RowMark>}
      <span id={id} className="min-w-0 flex-1 text-label tracking-[0.015em] text-ink-secondary max-sm:basis-36">
        {problem ? <HintOrError hint={words} error={problem} /> : words}
      </span>
      <div className={rowEndCls}>
        <Button size="row" disabled={busy} aria-describedby={id} onClick={() => void answer(true)}>{t("kept.use")}</Button>
        <Button size="row" disabled={busy} aria-describedby={id} onClick={() => void answer(false)}>{t("kept.remove")}</Button>
      </div>
    </div>
  );
}

export function KeptChoices({ title, underMark }: { title: string; underMark: boolean }) {
  return useKeptChoices().filter((choice) => choice.label === title).map(({ label: _shownAbove, ...choice }) => <KeptRow key={choice.ids[0]} {...choice} underMark={underMark} />);
}

export function KeptChoicesOf({ titles }: { titles: readonly string[] }) {
  return useKeptChoices().filter((choice) => titles.includes(choice.label)).map((choice) => <KeptRow key={choice.ids[0]} {...choice} underMark />);
}

export function KeptValuesUnread() {
  const { value, failed, askAgain } = useKeptValues();
  return !value && failed && <Rows><LoadFailed askAgain={askAgain}>{t("kept.loadFailed")}</LoadFailed></Rows>;
}

export function KeptVersions({ of, entry, insideRow }: { of: "contact" | "mailbox" | "key"; entry: string; insideRow?: boolean }) {
  return useKeptVersions(of, entry).map(({ id, from, at }) => <KeptRow key={id} ids={[id]} from={from} at={at} ownKey={of === "key"} insideRow={insideRow} underMark={insideRow} />);
}
