import { Fragment, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { widgetNumber, widgetString, widgetTakesOther, type WidgetNode } from "../../../../../../packages/shared/widget";
import { isChoiceList, WidgetChoices, widgetPieces } from "./WidgetChoices";
import { OTHER_OPTION, useChosenByPress, useWidgetForm, WidgetOtherInput } from "./WidgetControls";
import { WIDGET_ROW, WidgetListRow, WidgetNodeView } from "./WidgetNodes";
import { ALIGN, fourSides, kids } from "./widget-style";
import { Radio, RadioGroup } from "@/components/atoms/Radio";
import { Pressable } from "@/components/atoms/Pressable";

const isRow = (node: WidgetNode | undefined): boolean => node?.type === "Row" || node?.type === "Checkbox";
const isRows = (node: WidgetNode | undefined): boolean => isRow(node) || node?.type === "ListViewItem";

function roomBetween(above: WidgetNode | undefined, below: WidgetNode | undefined): number {
  if (!above || !below || above.type === "Divider" || below.type === "Divider") return 0;
  return isRow(above) && isRow(below) ? 0 : 12;
}

export function WidgetBody({ root, headed }: { root: WidgetNode; headed: boolean }) {
  const form = useWidgetForm();
  const children = kids(root);
  if (root.type === "ListView") return <ListBody root={root} items={children} headed={headed} />;
  if (!children.length) return null;
  const pieces = widgetPieces(children, form);
  const first = pieces[0]!.node;
  const last = pieces[pieces.length - 1]!.node;
  const edge = (node: WidgetNode) => isChoiceList(node, form) ? 8 : isRows(node) ? 6 : 16;
  const [top, right, bottom, left] = fourSides(root.padding) ?? [headed ? 0 : edge(first), 16, edge(last), 16];
  return (
    <div className="flex min-w-0 flex-col" style={{ padding: `${top}px ${right}px ${bottom}px ${left}px` }}>
      {pieces.map(({ node: child, run }, index) => {
        const above = pieces[index - 1]?.node;
        const below = pieces[index + 1]?.node;
        const room = roomBetween(above, child);
        return (
          <Fragment key={child.id ?? index}>
            {room > 0 && <div aria-hidden="true" className="shrink-0" style={{ height: room }} />}
            {run ? <WidgetChoices run={run} /> : (
              <WidgetNodeView
                node={child}
                where={{
                  axis: "col",
                  gap: roomBetween(child, below),
                  card: { top: index === 0 ? top : 0, left, right },
                  room: [isRow(above) ? 0 : 12, isRow(below) ? 0 : 12],
                }}
              />
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

function ListBody({ root, items, headed }: { root: WidgetNode; items: WidgetNode[]; headed: boolean }) {
  const [all, setAll] = useState(false);
  const form = useWidgetForm();
  const limit = widgetNumber(root, "limit");
  const name = widgetString(root, "name");
  const chosenAt = name ? items.findIndex((item) => item.value === form.values[name]) : -1;
  const shown = limit && !all && items.length > limit && chosenAt < limit ? items.slice(0, limit) : items;
  if (!items.length) return null;
  const more = shown.length < items.length && (
    <Pressable look="row" onClick={() => setAll(true)} className="flex min-h-11 items-center rounded-card px-3 text-label font-medium text-ink-secondary">
      {t("widget.showAll", { count: items.length })}
    </Pressable>
  );
  return (
    <div className={cn("flex min-w-0 flex-col px-2 pb-2", !headed && "pt-2")}>
      {name ? <ChoiceRows rows={shown} name={name} required={root.required === true} takesOther={widgetTakesOther(root)} more={more} /> : (
        <>
          <div role="list" className="flex min-w-0 flex-col">
            {shown.map((item, index) => (
              <div role="listitem" key={item.id ?? index} className="flex min-w-0">
                {item.type === "ListViewItem" ? <WidgetListRow node={item} /> : <WidgetNodeView node={item} where={{ axis: "col", gap: 0 }} />}
              </div>
            ))}
          </div>
          {more}
        </>
      )}
    </div>
  );
}

function ChoiceRows({ rows, name, required, takesOther, more }: { rows: WidgetNode[]; name: string; required: boolean; takesOther: boolean; more: ReactNode }) {
  const form = useWidgetForm();
  const { isChosenByPress, chose, hands } = useChosenByPress();
  const isOther = Object.hasOwn(form.other, name);
  const chosen = isOther ? OTHER_OPTION : form.values[name];
  const invalid = form.invalid === name;
  const first = rows.some((row) => row.value === chosen) || isOther ? chosen : rows[0]!.value;
  const drawRow = (value: string, align: string, gap: number, content: ReactNode) => (
    <label
      key={value}
      data-chosen={value === chosen || undefined}
      className={cn(WIDGET_ROW, align, "data-chosen:bg-inset", (value === chosen || !form.locked) && "group/row", !form.locked && "cursor-pointer hover:bg-inset")}
      style={{ gap }}
    >
      <Radio value={value} fades={false} wrong={invalid} data-widget-field={value === first ? name : undefined} />
      {content}
    </label>
  );
  return (
    <div className="flex min-w-0 flex-col" {...hands}>
      <RadioGroup
        label={form.fields.get(name)?.label ?? name}
        required={required}
        wrong={invalid}
        aria-describedby={invalid ? form.errorId : undefined}
        disabled={form.locked}
        value={typeof chosen === "string" && chosen ? chosen : null}
        onValueChange={(value) => {
          chose();
          if (value === OTHER_OPTION) form.chooseOther(name);
          else form.setValue(name, value);
        }}
        className="flex min-w-0 flex-col"
      >
        {rows.map((row) => {
          const gap = widgetNumber(row, "gap") ?? 12;
          return drawRow(String(row.value), ALIGN[widgetString(row, "align") ?? "center"]!, gap,
            kids(row).map((child, at) => <WidgetNodeView key={child.id ?? at} node={child} where={{ axis: "row", gap, item: true, lead: at === 0 }} />));
        })}
        {more}
        {takesOther && drawRow(OTHER_OPTION, ALIGN.center!, 12, <span dir="auto" className="min-w-0 text-body text-ink">{t("question.other")}</span>)}
      </RadioGroup>
      {isOther && <div className="px-3 pb-1 pt-1.5"><WidgetOtherInput name={name} focus={isChosenByPress} /></div>}
    </div>
  );
}
