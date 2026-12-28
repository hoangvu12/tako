import { widgetString, type WidgetNode } from "../../../../../../packages/shared/widget";
import { CARD_FIELD_SHARE, CardCaption, ROOM_FOR_A_TIME } from "./CardFields";
import {
  useWidgetForm, widgetFieldId, WidgetCheckbox, WidgetDatePicker, WidgetDayPicker, WidgetInput, WidgetRadioGroup, WidgetSelect, WidgetTextarea, WidgetTimePicker,
} from "./WidgetControls";
import type { WidgetWhere } from "./WidgetNodes";

const BOXES = new Set(["Select", "DatePicker", "TimePicker", "Input", "Textarea"]);
export const WIDGET_FIELD_TYPES: ReadonlySet<string> = new Set([...BOXES, "DayPicker", "Checkbox", "RadioGroup"]);

export function WidgetFieldView({ node, where }: { node: WidgetNode; where: WidgetWhere }) {
  const form = useWidgetForm();
  if (node.type === "Checkbox") return <WidgetCheckbox node={node} />;
  const name = widgetString(node, "name") ?? "";
  const label = widgetString(node, "label");
  const captioned = label !== undefined && !form.labelled.has(name);
  const inRow = where.axis === "row";
  const besideWords = inRow && !captioned && node.block !== true && node.type !== "Textarea";
  const group = node.type === "RadioGroup" || node.type === "DayPicker";
  const captionId = `${widgetFieldId(form, name)}-label`;
  const labelledBy = captioned && group ? captionId : undefined;
  const control = node.type === "Select" ? <WidgetSelect node={node} />
    : node.type === "DatePicker" ? <WidgetDatePicker node={node} />
      : node.type === "TimePicker" ? <WidgetTimePicker node={node} />
        : node.type === "DayPicker" ? <WidgetDayPicker node={node} labelledBy={labelledBy} end={besideWords} />
          : node.type === "RadioGroup" ? <WidgetRadioGroup node={node} labelledBy={labelledBy} />
            : node.type === "Input" ? <WidgetInput node={node} />
              : <WidgetTextarea node={node} />;
  if (besideWords) return BOXES.has(node.type) ? <div className="w-52 max-w-[60%]">{control}</div> : control;
  const shares = inRow && (captioned || BOXES.has(node.type));
  const isDateOrTime = node.type === "DatePicker" || node.type === "TimePicker";
  if (!captioned && !shares) return control;
  return (
    <div className="flex min-w-0 flex-col gap-1.5" style={shares ? { flex: CARD_FIELD_SHARE, minWidth: isDateOrTime && where.wraps ? ROOM_FOR_A_TIME : undefined } : undefined}>
      {captioned && <CardCaption id={captionId} htmlFor={group ? undefined : widgetFieldId(form, name)}>{label}</CardCaption>}
      {control}
    </div>
  );
}
