import { Fragment, useState, type ReactNode } from "react";

import type { JobWords, KnownJob, KnownJobSpot, KnownJobStep } from "../../../../../../packages/shared/known-jobs";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { Shown } from "@/state/server-data/use-read";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { NotRefreshed } from "@/components/molecules/LoadFailed";
import { rowCls } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { computersOf, systemName } from "./job-words";

const HISTORY = new Map<unknown, LocaleKey>([["back", "botPanel.jobs.step.back"], ["forward", "botPanel.jobs.step.forward"], ["reload", "botPanel.jobs.step.reload"]]);

const filled = (sentence: LocaleKey, slots: Record<string, ReactNode> = {}): ReactNode =>
  t(sentence).split(/\{(\w+)\}/).map((part, at) => <Fragment key={at}>{at % 2 ? slots[part] : part}</Fragment>);

function Words({ of }: { of: JobWords }) {
  return of.map((part, at) => typeof part === "string" ? <Fragment key={at}>{part}</Fragment>
    : <mark key={at} className="rounded-square bg-warning/16 box-decoration-clone px-1.5 py-px text-warning">{t("botPanel.jobs.step.named", { what: part.blank })}</mark>);
}

function Quoted({ of }: { of: JobWords }) {
  return of.some((part) => typeof part === "string") ? filled("botPanel.jobs.step.quoted", { what: <Words of={of} /> }) : <Words of={of} />;
}

function pageOf(address: JobWords): JobWords {
  const query = address.findIndex((part) => typeof part === "string" && part.includes("?"));
  const page = query < 0 ? address : address.slice(0, query + 1);
  return page.map((part, at) => typeof part !== "string" ? part
    : part.replace(/^https?:\/\//, "").replace(/\?.*/, "").replace(page.length === 1 && at === 0 ? /\/$/ : "", ""));
}

const PART_OF_WINDOW: Record<NonNullable<KnownJobSpot["at"]>, LocaleKey> = {
  "top-left": "botPanel.jobs.step.at.topLeft", "top-middle": "botPanel.jobs.step.at.top", "top-right": "botPanel.jobs.step.at.topRight",
  "middle-left": "botPanel.jobs.step.at.left", "middle-middle": "botPanel.jobs.step.at.middle", "middle-right": "botPanel.jobs.step.at.right",
  "bottom-left": "botPanel.jobs.step.at.bottomLeft", "bottom-middle": "botPanel.jobs.step.at.bottom", "bottom-right": "botPanel.jobs.step.at.bottomRight",
};
const IN_A_CORNER = /^(?:top|bottom)-(?:left|right)$/;

function whereIs({ at, rightOf, leftOf, inRow }: KnownJobSpot, place: string): ReactNode {
  if (at && IN_A_CORNER.test(at)) return t(PART_OF_WINDOW[at]);
  if (rightOf?.length) return filled("botPanel.jobs.step.rightOf", { what: <Words of={rightOf} /> });
  if (leftOf?.length) return filled("botPanel.jobs.step.leftOf", { what: <Words of={leftOf} /> });
  if (inRow?.length) return filled("botPanel.jobs.step.near", { what: <Words of={inRow} /> });
  return at ? t(PART_OF_WINDOW[at]) : t("botPanel.jobs.step.in", { what: place });
}

const PRESS_NAMELESS = new Map<string | undefined, LocaleKey>([
  ["button", "botPanel.jobs.step.pressButton"], ["link", "botPanel.jobs.step.pressLink"], ["checkbox", "botPanel.jobs.step.pressCheckbox"],
  ["image", "botPanel.jobs.step.pressPicture"], ["img", "botPanel.jobs.step.pressPicture"],
]);

function Sentence({ step: { do: act, name, kind, nameless, near, text = [], readAfter, address }, place }: { step: KnownJobStep; place: string }): ReactNode {
  const what = readAfter ? filled("botPanel.jobs.step.readAfter", { what: <Quoted of={readAfter} /> }) : <Quoted of={text} />;
  const where = whereIs(nameless ?? {}, place), field = name && <Quoted of={name} />;
  switch (act) {
    case "open": {
      if (!address?.length) return filled("botPanel.jobs.step.open", { what: place });
      const inHistory = HISTORY.get(address[0]);
      return inHistory ? t(inHistory) : filled("botPanel.jobs.step.open", { what: <Words of={pageOf(address)} /> });
    }
    case "press": return name ? filled("botPanel.jobs.step.press", { what: <Words of={name} /> }) : filled(PRESS_NAMELESS.get(kind) ?? "botPanel.jobs.step.pressSpot", { where });
    case "type":
      if (!text.length && !readAfter) return name ? filled("botPanel.jobs.step.clear", { what: <Words of={name} /> }) : filled("botPanel.jobs.step.clearField", { where });
      return filled(name ? "botPanel.jobs.step.type" : "botPanel.jobs.step.typeField", { what, field, where });
    case "choose": return filled(name ? "botPanel.jobs.step.choose" : "botPanel.jobs.step.chooseField", { what, field, where });
    case "key": return filled("botPanel.jobs.step.key", { what: <Words of={text} /> });
    case "scroll": return t(text[0] === "up" ? "botPanel.jobs.step.scrollUp" : "botPanel.jobs.step.scrollDown");
    case "wait": return filled("botPanel.jobs.step.wait", { what });
    case "read": return near ? filled("botPanel.jobs.step.readLine", { what: <Quoted of={near} /> }) : t("botPanel.jobs.step.readPage");
    default: return act satisfies never;
  }
}

function RowOfThing({ step: { do: act, name, near } }: { step: KnownJobStep }) {
  if (!name || !near?.length || act === "read") return null;
  return <span className="text-ink-secondary"> ({filled("botPanel.jobs.step.near", { what: <Words of={near} /> })})</span>;
}

const changesEachTime = ({ name, nameless, near, text, readAfter, address }: KnownJobStep) =>
  [name, nameless?.rightOf, nameless?.leftOf, nameless?.inRow, near, text, readAfter, address].some((words) => words?.some((part) => typeof part !== "string"));

function StepRow({ step, place, number, isWhereItStopped }: { step: KnownJobStep; place: string; number: number; isWhereItStopped: boolean }) {
  const note = isWhereItStopped ? t("botPanel.jobs.stoppedHere") : changesEachTime(step) ? t("botPanel.jobs.changes") : null;
  return (
    <li className={rowCls}>
      <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-fill text-small text-ink-secondary tabular-nums">{number}</span>
      <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
        <div data-row-title="" className="min-w-0 flex-1 text-label text-ink [overflow-wrap:anywhere]"><Sentence step={step} place={place} /><RowOfThing step={step} /></div>
        {note && <div data-row-note="" className={cn("text-small sm:w-31", isWhereItStopped ? "text-warning" : "text-ink-secondary")}>{note}</div>}
      </div>
    </li>
  );
}

export function JobSteps({ job, shown: read }: { job: KnownJob; shown: Shown<unknown> }) {
  const [picked, setPicked] = useState<string | null>(null);
  const { ways, stoppedLastTime } = job;
  const lastSystem = stoppedLastTime?.system ?? computersOf(job)[0]?.system;
  const shown = ways.find(({ system }) => system === picked) ?? ways.find(({ system }) => system === lastSystem) ?? ways[0];
  if (!shown) return null;
  const stoppedAt = stoppedLastTime?.system === shown.system ? stoppedLastTime.step : undefined;
  return (
    <Card label={t("botPanel.jobs.steps")}
      action={(
        <span className="flex items-center gap-4">
          <NotRefreshed of={read} />
          {ways.length > 1 && (
            <SegmentedControl label={t("botPanel.jobs.stepsOn")} value={shown.system} onValueChange={setPicked}
              options={ways.map(({ system }) => ({ value: system, label: systemName(system) }))} />
          )}
        </span>
      )}>
      <ol className="m-0 flex list-none flex-col p-0 sm:[--row-gap:12px] sm:[--row-min:40px] sm:[--row-y:6px]">
        {shown.steps.map((step, index) => <StepRow key={index} step={step} place={job.where} number={index + 1} isWhereItStopped={stoppedAt === index + 1} />)}
      </ol>
    </Card>
  );
}
