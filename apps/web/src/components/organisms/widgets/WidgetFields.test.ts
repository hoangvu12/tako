// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { BotEditorStore, type Message, type useStore } from "@/state/store";
import { setLocale, t } from "@/lib/i18n";
import { listed, pickFromList, saysTime } from "@/testing/pick-from-list";
import { WIDGET_SAMPLES } from "../../../../../../packages/shared/widget-samples";
import { dayList, parseWidgetInput, type WidgetRoot } from "../../../../../../packages/shared/widget";
import { WidgetMessage } from "./WidgetMessage";
import { widgetDaysCaption, widgetWeekdays } from "./widget-days";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function parse(input: unknown): WidgetRoot {
  const parsed = parseWidgetInput(input);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}
const sample = (name: string) => parse(WIDGET_SAMPLES[name]);
const row = (root: WidgetRoot): Message => ({ id: cardId, role: "bot", kind: "widget", at: 1, text: "fallback", widget: { v: 1, root } });

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const store = { state: {}, dispatch: vi.fn(), flushBotPatches: vi.fn(async () => null) } as unknown as ReturnType<typeof useStore>;

let host: HTMLDivElement;
let root: Root;
let cardsMade = 0;
let cardId: string;
const mount = (root_: WidgetRoot) => act(() => root.render(createElement(BotEditorStore, { value: store, children: createElement(WidgetMessage, { botId: "scout", threadId: "t1", message: row(root_) }) })));
const find = <T extends Element = HTMLElement>(selector: string) => host.querySelector<T>(selector);
const all = <T extends Element = HTMLElement>(selector: string) => Array.from(host.querySelectorAll<T>(selector));
const field = <T extends HTMLElement>(name: string) => find<T>(`[data-widget-field="${name}"]`)!;
const button = (label: string) => all<HTMLButtonElement>("button").find((element) => element.textContent?.trim() === label);
const key = (element: Element, name: string) => act(() => { element.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); });
const typeInto = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const sent = () => JSON.parse(String(fetchMock.mock.calls.at(-1)![1]!.body)).widgetAction.values;

beforeEach(() => {
  cardId = `card-${++cardsMade}`;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a field with an answer that can't be right", () => {
  it("says why under the field, for the eyes and for a screen reader", () => {
    mount(parse({ type: "Card", children: [{ type: "Input", name: "email", label: "Email", inputType: "email", defaultValue: "ana" }] }));
    const email = field<HTMLInputElement>("email");
    expect(find('[role="alert"]')).toBeNull();
    act(() => { email.focus(); email.blur(); });
    const why = find('[role="alert"]')!;
    expect(why.textContent).toBe(t("settings.profile.emailShape"));
    expect(document.getElementById(email.getAttribute("aria-describedby")!)).toBe(why);
  });

  it("takes the words back as soon as the answer is right", () => {
    mount(parse({ type: "Card", children: [{ type: "Input", name: "email", label: "Email", inputType: "email", defaultValue: "ana" }] }));
    const email = field<HTMLInputElement>("email");
    act(() => { email.focus(); email.blur(); email.focus(); });
    typeInto(email, "ana@example.com");
    expect(find('[role="alert"]')).toBeNull();
  });
});

describe("a field's own label", () => {
  it("is drawn once above the field and tied to it, for every kind of field", () => {
    mount(sample("bookCall"));
    const labelFor = (text: string) => all<HTMLLabelElement>("label").find((label) => label.textContent === text)!;
    expect(labelFor("Date").htmlFor).toBe(field("date").id);
    expect(labelFor("Time").htmlFor).toBe(field("time").id);
    expect(labelFor("Note").htmlFor).toBe(field("note").id);
    const group = find('[role="radiogroup"]')!;
    expect(document.getElementById(group.getAttribute("aria-labelledby")!)!.textContent).toBe("Length");
    expect(all("label").some((label) => label.textContent === "Length")).toBe(false);
    for (const words of ["Date", "Time", "Length", "Note"]) expect(host.textContent!.split(words).length - 1).toBe(1);
  });

  it("gives way to a Label node that names the same field", () => {
    mount(parse({ type: "Card", children: [
      { type: "Label", value: "Due", fieldName: "due" },
      { type: "DatePicker", name: "due", label: "Due date" },
      { type: "Input", name: "email", label: "Email" },
      { type: "Checkbox", name: "remind", label: "Remind me" },
    ] }));
    expect(host.textContent).not.toContain("Due date");
    expect(all<HTMLLabelElement>("label").find((label) => label.textContent === "Due")!.htmlFor).toBe(field("due").id);
    expect(all<HTMLLabelElement>("label").find((label) => label.textContent === "Email")!.htmlFor).toBe(field("email").id);
    expect(host.textContent!.split("Remind me").length - 1).toBe(1);
    expect(field<HTMLInputElement>("remind").closest("label")!.textContent).toBe("Remind me");
  });

  it("gives each field in a row of fields an equal share of at least 160px", () => {
    mount(sample("bookCall"));
    const shares = ["date", "time"].map((name) => field(name).closest<HTMLElement>("[style]")!.style.flex);
    expect(shares).toEqual(["1 1 160px", "1 1 160px"]);
  });
});

describe("TimePicker", () => {
  const picker = (props: Record<string, unknown> = {}) => parse({
    type: "Card",
    children: [{ type: "TimePicker", name: "at", label: "At", ...props }],
    confirm: { label: "Save", action: { type: "x.save" } },
  });
  const offered = () => listed().map((option) => option.textContent);
  const open = () => act(async () => { field("at").click(); });

  it("offers a time every step from min to max, and the time it holds between two", async () => {
    mount(picker({ min: "09:00", max: "10:00", step: 30, defaultValue: "9:40" }));
    expect(field("at").textContent).toBe(saysTime("09:40"));
    await open();
    expect(offered()).toEqual(["09:00", "09:30", "09:40", "10:00"].map(saysTime));
  });

  it("offers every quarter of the day when the bot sets no bounds, and builds none of it while it is closed", async () => {
    mount(picker());
    expect(offered()).toEqual([]);
    await open();
    expect(offered()).toHaveLength(96);
    key(document.activeElement!, "Escape");
    await vi.waitFor(() => expect(offered()).toEqual([]));
  });

  it("opens on the time it holds, walks the list from the keyboard, and sends HH:MM", async () => {
    mount(picker({ defaultValue: "9:30", min: "08:00", max: "12:00", step: 30 }));
    const trigger = field("at");
    const reached = () => document.activeElement!.textContent;
    act(() => trigger.focus());
    key(trigger, "ArrowDown");
    await vi.waitFor(() => expect(reached()).toBe(saysTime("09:30")));
    expect(document.activeElement!.getAttribute("aria-selected")).toBe("true");
    key(document.activeElement!, "ArrowDown");
    key(document.activeElement!, "ArrowDown");
    expect(reached()).toBe(saysTime("10:30"));
    key(document.activeElement!, "End");
    expect(reached()).toBe(saysTime("12:00"));
    key(document.activeElement!, "Home");
    expect(reached()).toBe(saysTime("08:00"));
    key(document.activeElement!, "Enter");
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(trigger.textContent).toBe(saysTime("08:00"));
    await act(async () => { button("Save")!.click(); });
    expect(sent()).toEqual({ at: "08:00" });
  });

  it("opens near the time it is now when none is picked", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 14, 14, 20) });
    try {
      mount(picker({ step: 60 }));
      await open();
      await vi.waitFor(() => expect(document.activeElement!.textContent).toBe(saysTime("15:00")));
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes a time by a click, and clears to nothing", async () => {
    mount(picker({ clearable: true, step: 60 }));
    const trigger = field("at");
    expect(trigger.textContent).toBe(t("widget.time.choose"));
    await pickFromList(trigger, saysTime("14:00"));
    expect(trigger.textContent).toBe(saysTime("14:00"));
    act(() => find<HTMLButtonElement>(`button[aria-label="${t("widget.clear", { label: "At" })}"]`)!.click());
    expect(trigger.textContent).toBe(t("widget.time.choose"));
    expect(document.activeElement).toBe(trigger);
    await act(async () => { button("Save")!.click(); });
    expect(sent()).toEqual({ at: "" });
  });
});

describe("DayPicker", () => {
  const days = (props: Record<string, unknown> = {}) => parse({
    type: "Card",
    children: [{ type: "DayPicker", name: "days", label: "Repeat on", ...props }],
    confirm: { label: "Save", action: { type: "x.save" } },
  });
  const toggles = () => all<HTMLButtonElement>("button[aria-pressed]");
  const caption = () => find('[aria-live="polite"]')!.textContent;
  const group = () => toggles()[0]!.closest<HTMLElement>('[role="group"]')!;

  it("draws seven toggles, Monday first, with the days' full names", () => {
    mount(days({ defaultValue: "mon,tue,wed,thu,fri" }));
    expect(toggles().map((day) => day.getAttribute("aria-label"))).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
    expect(toggles().map((day) => day.getAttribute("aria-pressed"))).toEqual(["true", "true", "true", "true", "true", "false", "false"]);
    expect(caption()).toBe(t("widget.days.weekdays"));
    expect(document.getElementById(group().getAttribute("aria-labelledby")!)!.textContent).toBe("Repeat on");
  });

  it("says what is picked, and sends it in week order", async () => {
    mount(days({ defaultValue: "sat" }));
    const tap = (day: string) => act(() => toggles()[["mon", "tue", "wed", "thu", "fri", "sat", "sun"].indexOf(day)]!.click());
    tap("sun");
    expect(caption()).toBe(t("widget.days.weekends"));
    for (const day of ["mon", "tue", "wed", "thu", "fri"]) tap(day);
    expect(caption()).toBe(t("widget.days.everyDay"));
    for (const day of ["tue", "wed", "fri", "sat", "sun"]) tap(day);
    expect(caption()).toBe("Mon, Thu");
    expect(widgetDaysCaption("")).toBe(t("widget.days.none"));
    for (const value of ["mon,tue,wed,thu,fri,sat,sun", "mon,tue,wed,thu,fri", "sat,sun", "mon,thu", "tue,sun"]) expect(widgetDaysCaption(value)).toBe(dayList(value));
    await act(async () => { button("Save")!.click(); });
    expect(sent()).toEqual({ days: "mon,thu" });
  });

  it("names the days in the app's language, also after it changes", () => {
    expect(widgetDaysCaption("mon,thu")).toBe("Mon, Thu");
    setLocale("de");
    try {
      expect(widgetDaysCaption("mon,thu")).toBe("Mo, Do");
      expect(widgetWeekdays()[0]!.name).toBe("Montag");
    } finally {
      setLocale("en");
    }
  });

  it("is one stop for Tab, and the arrow keys move along the week", () => {
    mount(days());
    expect(toggles().map((day) => day.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);
    act(() => toggles()[0]!.focus());
    key(toggles()[0]!, "ArrowRight");
    expect(document.activeElement).toBe(toggles()[1]);
    expect(toggles()[1]!.tabIndex).toBe(0);
    key(toggles()[1]!, "End");
    expect(document.activeElement).toBe(toggles()[6]);
    key(toggles()[6]!, "ArrowLeft");
    expect(document.activeElement).toBe(toggles()[5]);
  });

  it("needs at least one day before confirm sends, when it is required", async () => {
    mount(days({ required: true }));
    await act(async () => { button("Save")!.click(); });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(find('[role="alert"]')!.textContent).toBe(t("widget.required", { label: "Repeat on" }));
    expect(group().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(toggles()[0]);
    act(() => toggles()[2]!.click());
    await act(async () => { button("Save")!.click(); });
    expect(sent()).toEqual({ days: "wed" });
  });
});

describe("a widget table", () => {
  it("is the app's own table: copy, CSV and expand, with the widget's columns and alignment", () => {
    mount(sample("spendTable"));
    const table = find(".rich-table")!;
    expect(table.querySelector(`input[aria-label="${t("table.search")}"]`)).toBeNull();
    for (const action of ["table.copy", "table.download", "table.expand"] as const) expect(table.querySelector(`button[aria-label="${t(action)}"]`)).not.toBeNull();
    expect(all("thead th").map((cell) => cell.textContent)).toEqual(["Bot", "Runs", "Cost"]);
    expect(all<HTMLElement>("thead th")[2]!.style.textAlign).toBe("end");
    expect(all<HTMLElement>("tbody td").filter((_, index) => index % 3 === 2).map((cell) => cell.style.textAlign)).toEqual(["end", "end", "end", "end"]);
    expect(all("tbody tr").map((line) => line.textContent)).toEqual(["Scout38$21.40", "Chief of Staff7$9.85", "Kiwi52$6.35", "Nori11$4.50"]);
    expect(find('[role="region"]')!.getAttribute("aria-label")).toBe("Spend by bot");
  });

  it("leaves out the heading row of a table with none, and spreads a cell over the columns it spans", () => {
    mount(parse({ type: "Card", children: [{ type: "Table", children: [
      { type: "Table.Row", children: [{ type: "Table.Cell", colSpan: 2, children: [{ type: "Text", value: "Wide" }] }, { type: "Table.Cell", children: [{ type: "Text", value: "C" }] }] },
      { type: "Table.Row", children: [{ type: "Table.Cell", vAlign: "end", children: [{ type: "Text", value: "A" }] }, { type: "Table.Cell", children: [{ type: "Badge", label: "B" }] }, { type: "Table.Cell", children: [] }] },
    ] }] }));
    expect(find("thead")!.hidden).toBe(true);
    expect(all("tbody tr")[0]!.querySelectorAll("td")).toHaveLength(3);
    expect(all("tbody tr").map((line) => line.textContent)).toEqual(["WideC", "AB"]);
    expect(all<HTMLElement>("tbody tr")[1]!.querySelector("td")!.style.verticalAlign).toBe("bottom");
  });
});

describe("a narrow card", () => {
  const sized = (width: number) => vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    { width, height: 400, top: 0, left: 0, right: width, bottom: 400, x: 0, y: 0, toJSON: () => ({}) } as DOMRect,
  );

  it("stacks a label over its field, which takes the whole width, and sits them side by side when there is room", () => {
    sized(340);
    mount(sample("routineForm"));
    expect(find("[data-widget]")!.hasAttribute("data-widget-compact")).toBe(true);

    act(() => root.unmount());
    root = createRoot(host);
    sized(600);
    mount(sample("routineForm"));
    expect(find("[data-widget]")!.hasAttribute("data-widget-compact")).toBe(false);
  });
});

describe("a radio group or a dropdown the person may answer in their own words", () => {
  const form = (more: Record<string, unknown> = {}) => parse({ type: "Card", confirm: { label: "Save", action: { type: "save" } }, children: [
    { type: "RadioGroup", name: "size", label: "Size", options: ["S", "M"], ...more },
    { type: "Select", name: "length", label: "Length", options: ["15 min", "30 min"], ...more },
  ] });
  const other = (name: string) => find<HTMLInputElement>(`input[data-widget-other="${name}"]`);
  const save = () => act(async () => { button("Save")!.click(); });
  const pressed = () => JSON.parse(String(fetchMock.mock.calls.at(-1)![1]!.body)).widgetAction;

  it("lets a pick be taken back when the bot said clearable", async () => {
    mount(form({ clearable: true }));
    await pickFromList(field("length"), "15 min");
    expect(field("length").textContent).toBe("15 min");
    act(() => find<HTMLButtonElement>(`button[aria-label="${t("widget.clear", { label: "Length" })}"]`)!.click());
    expect(field("length").textContent).toBe(t("widget.choose"));
    await save();
    expect(pressed().values).toEqual({ size: "", length: "" });
  });

  it("adds Other as the last radio, and opens a field for their words when it is chosen", async () => {
    mount(form());
    const radios = all<HTMLInputElement>('input[type="radio"]');
    expect(radios.map((radio) => radio.closest("label")!.textContent)).toEqual(["S", "M", t("question.other")]);
    expect(other("size")).toBeNull();
    act(() => radios[2]!.click());
    expect(radios[2]!.checked).toBe(true);
    expect(document.activeElement).toBe(other("size"));
    typeInto(other("size")!, "XL");
    await save();
    expect(pressed()).toEqual({ messageId: cardId, ref: "confirm", rev: 0, values: { size: "", length: "" }, other: { size: "XL" } });
  });

  it("adds Other as the last choice of a dropdown, and opens a field for their words when it is picked", async () => {
    mount(form());
    await pickFromList(field("length"), t("question.other"));
    await vi.waitFor(() => expect(document.activeElement).toBe(other("length")));
    typeInto(other("length")!, "45 min");
    await save();
    expect(pressed().other).toEqual({ length: "45 min" });
    expect(pressed().values).toEqual({ size: "", length: "" });
  });

  it("leaves the focus alone when the person comes back to an answer in their own words", async () => {
    mount(form());
    await pickFromList(field("length"), t("question.other"));
    act(() => { all<HTMLInputElement>('input[type="radio"]')[2]!.click(); });
    typeInto(other("length")!, "45 min");
    act(() => root.render(null));
    mount(form());
    expect(other("length")!.value).toBe("45 min");
    expect(host.contains(document.activeElement)).toBe(false);
  });

  it("does not press the list row it stands in when an option is picked", async () => {
    mount(parse({ type: "ListView", children: [{ type: "ListViewItem", onClickAction: { type: "row.open" }, children: [{ type: "Text", value: "A row" }, { type: "Select", name: "length", label: "Length", options: ["15 min", "30 min"] }] }] }));
    await pickFromList(field("length"), "30 min");
    expect(field("length").textContent).toBe("30 min");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops their words when an option of the dropdown is picked after all", async () => {
    mount(form());
    await pickFromList(field("length"), t("question.other"));
    typeInto(other("length")!, "45 min");
    await pickFromList(field("length"), "30 min");
    expect(other("length")).toBeNull();
    await save();
    expect(pressed()).toEqual({ messageId: cardId, ref: "confirm", rev: 0, values: { size: "", length: "30 min" } });
  });

  it("offers no Other where the bot said allowOther: false", async () => {
    mount(form({ allowOther: false }));
    expect(all('input[type="radio"]')).toHaveLength(2);
    await act(async () => { field("length").click(); });
    expect(listed().map((option) => option.textContent)).toEqual(["15 min", "30 min"]);
    expect(host.textContent).not.toContain(t("question.other"));
  });
});
