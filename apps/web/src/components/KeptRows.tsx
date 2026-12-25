import { useId, useState } from "react";

import { lastWhen } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { answerKept, useKeptChoices, useKeptVersions } from "@/lib/kept-values";
import { friendlyError } from "@/lib/plain-error";
import { rowCls, rowEndCls, RowMark } from "./ListRows";
import { rowButtonCls } from "./ui/GrokDialog";

interface Kept { ids: readonly string[]; from: string; at: number; value?: string; ownKey?: boolean }

function keptWords({ from: device, at, value, ownKey }: Kept): string {
  const date = at ? lastWhen(at) : "";
  if (ownKey) return date ? t("kept.key", { device, date }) : t("kept.key.undated", { device });
  if (value === undefined) return date ? t("kept.version", { device, date }) : t("kept.version.undated", { device });
  return date ? t("kept.value", { device, date, value }) : t("kept.value.undated", { device, value });
}

function KeptRow({ label, underMark, insideRow, ...kept }: Kept & { label?: string; underMark?: boolean; insideRow?: boolean }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const answer = async (use: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      await answerKept(kept.ids, use);
    } catch (cause) {
      setProblem(friendlyError(cause));
      setBusy(false);
    }
  };
  return (
    <div data-kept-value="" className={cn(rowCls, "flex-wrap", insideRow && "min-h-0! px-0! pt-1! pb-0!")}>
      {underMark && <RowMark>{null}</RowMark>}
      <span id={id} role={problem ? "alert" : undefined} className={cn("line-clamp-2 min-w-0 flex-1 text-[13px] leading-[18px] tracking-[0.015em] wrap-break-word max-sm:basis-36", problem ? "text-danger" : "text-ink-secondary")}>
        {problem ?? [label, keptWords(kept)].filter(Boolean).join(" · ")}
      </span>
      <div className={cn(rowEndCls, insideRow && "gap-x-2!")}>
        <button type="button" className={rowButtonCls} disabled={busy} aria-describedby={id} onClick={() => void answer(true)}>{t("kept.use")}</button>
        <button type="button" className={rowButtonCls} disabled={busy} aria-describedby={id} onClick={() => void answer(false)}>{t("kept.remove")}</button>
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

export function KeptVersions({ of, entry, insideRow }: { of: "contact" | "mailbox" | "key"; entry: string; insideRow?: boolean }) {
  return useKeptVersions(of, entry).map(({ id, from, at }) => <KeptRow key={id} ids={[id]} from={from} at={at} ownKey={of === "key"} insideRow={insideRow} underMark={insideRow} />);
}
