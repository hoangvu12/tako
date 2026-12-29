import { describe, expect, it } from "vite-plus/test";

import { readShowUi, readUiUpdate } from "./ui-card-short.ts";
import { uiCannotSend, uiCardAction, uiCardFallbackText, uiInputWrite, uiPickOne, uiTakesOwnWords, type UiCard } from "./ui-card.ts";

const BASIC = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
const TAKO = "https://github.com/hoangvu12/tako/a2ui/v1_0/catalog.json";

function shown(input: Parameters<typeof readShowUi>[0]): UiCard {
  const read = readShowUi(input);
  if (!read.ok) throw new Error(read.error);
  return read.value;
}

function updated(card: UiCard, input: Parameters<typeof readUiUpdate>[1]): UiCard {
  const read = readUiUpdate(card, input);
  if (!read.ok || read.value === "deleted") throw new Error(read.ok ? "deleted" : read.error);
  return read.value;
}

const byId = (card: UiCard) => Object.fromEntries(card.components.map((component) => [component.id, component]));

describe("readShowUi", () => {
  it("makes a whole A2UI card of components without ids, wrappers, version or surface", () => {
    const card = shown({ components: [
      { component: "Text", text: "#### Table for 2" },
      { component: "ChoicePicker", label: "Day", options: ["Friday", { label: "Saturday" }, { label: "Sunday", value: "sun" }], value: "sun" },
      { component: "DateTimeInput", label: "Time", enableTime: true },
      { component: "NumberStepper", label: "People", min: 2 },
      { component: "Button", text: "Book it", variant: "primary" },
    ] });
    expect(card).toMatchObject({ surfaceId: "card", catalogId: TAKO, dataModel: { Day: ["sun"], People: 2 } });
    expect(byId(card)).toEqual({
      root: { id: "root", component: "Column", children: ["root_1", "Day", "Time", "People", "root_5"] },
      root_1: { id: "root_1", component: "Text", text: "#### Table for 2" },
      Day: { id: "Day", component: "ChoicePicker", label: "Day", options: [{ label: "Friday", value: "Friday" }, { label: "Saturday", value: "Saturday" }, { label: "Sunday", value: "sun" }], value: { "@path": "/Day" } },
      Time: { id: "Time", component: "DateTimeInput", label: "Time", enableTime: true, value: { "@path": "/Time" } },
      People: { id: "People", component: "NumberStepper", label: "People", min: 2, value: { "@path": "/People" } },
      root_5: { id: "root_5", component: "Button", variant: "primary", child: "root_5_label", action: { event: { name: "Book it" } } },
      root_5_label: { id: "root_5_label", component: "Text", text: "Book it" },
    });
  });

  it("takes children, tabs, a dialog and a repeated row written in place, beside ids the bot chose", () => {
    const card = shown({ messages: [
      { createSurface: { dataModel: { guests: [{ name: "Ana" }] } } },
      { updateComponents: { components: [
        { component: "Card", child: { component: "Column", children: ["root_1_1_2", { component: "Text", text: "Second" }, { component: "List", children: { path: "/guests", componentId: { component: "Text", text: { "@path": "name" } } } }] } },
        { id: "root_1_1_2", component: "Text", text: "First" },
        { id: "views", component: "Tabs", tabs: [{ title: "Week", child: { component: "Modal", trigger: { component: "Button", text: "More" }, content: { id: "all", component: "Text", text: "Everything" } } }] },
      ] } },
    ] });
    const parts = byId(card);
    expect(parts.root!.children).toEqual(["root_1", "views"]);
    expect(parts.root_1_1!.children).toEqual(["root_1_1_2", "root_1_1_2_", "root_1_1_3"]);
    expect(parts.root_1_1_2_!.text).toBe("Second");
    expect(parts.root_1_1_3!.children).toEqual({ path: "/guests", componentId: "root_1_1_3_1" });
    expect(parts.views!.tabs).toEqual([{ title: "Week", child: "views_1" }]);
    expect(parts.views_1).toMatchObject({ trigger: "views_1_1", content: "all" });
  });

  it("takes a surface named only where its components are", () => {
    expect(shown({ messages: [{ updateComponents: { surfaceId: "s", components: [{ component: "Text", text: "Hi" }] } }] }).surfaceId).toBe("s");
  });

  it("uses a single component without an id as the whole card", () => {
    expect(byId(shown({ components: [{ component: "Card", child: { component: "Text", text: "Hi" } }] })).root).toMatchObject({ component: "Card", child: "root_1" });
  });

  it("keeps full A2UI messages as they were written", () => {
    const components = [
      { id: "root", component: "Column", children: ["note", "send"] },
      { id: "note", component: "TextField", label: "Note", value: { "@path": "/note" } },
      { id: "send", component: "Button", child: "words", action: { event: { name: "send" } } },
      { id: "words", component: "Text", text: "Send" },
    ];
    const full = [{ version: "1.0", createSurface: { surfaceId: "note", catalogId: BASIC, dataModel: { note: "Hello" } } }, { version: "1.0", updateComponents: { surfaceId: "note", components } }];
    expect(shown({ messages: full })).toEqual({ surfaceId: "note", catalogId: BASIC, components, dataModel: { note: "Hello" } });
  });

  it("says what is wrong with a start value, a repeated input without its own place and a call with both forms", () => {
    const refusal = (input: Parameters<typeof readShowUi>[0]) => {
      const read = readShowUi(input);
      return read.ok ? "" : read.error;
    };
    expect(refusal({ components: [{ id: "day", component: "ChoicePicker", label: "Day", options: ["Friday"], value: "friday" }] })).toBe('component "day": value must be a list of the picker\'s option values: Friday.');
    expect(refusal({ components: [{ id: "day", component: "ChoicePicker", label: "Day", options: [{ label: "Friday", value: "am" }, { label: "Friday", value: "pm" }] }] })).toBe('component "day": options has the label "Friday" twice.');
    expect(refusal({ components: [{ component: "List", children: { path: "/tasks", componentId: { id: "tick", component: "CheckBox", label: "Done", value: false } } }] })).toMatch(/^component "tick": value must be a data binding/);
    expect(refusal({ components: [{ component: "Text", text: "Hi" }], messages: [] })).toBe("send components or messages, not both.");
    expect(refusal({})).toMatch(/must be a non-empty list/);
    expect(refusal({ components: [{ id: "go", component: "Button", label: "Go" }] })).toBe('component "go": Button needs text.');
    expect(refusal({ components: [{ id: "when", component: "DateTimeInput", label: "When", value: "19:30" }] })).toBe('component "when": a DateTimeInput needs enableDate, enableTime or both.');
    expect(refusal({ components: [{ id: "root", component: "Text", text: "Ready?" }, { id: "go", component: "Button", text: "Go" }] })).toMatch(/^component "go" is on no part of the card/);
    expect(refusal({ messages: [{ updateComponents: { components: [{ id: "root", component: "Text", text: "Ready?" }, { component: "Button", text: "Go" }] } }] })).toMatch(/is on no part of the card/);
    expect(refusal({ components: [{ component: "ChoicePicker", label: "Day", options: [{ label: "Mon", value: { toString: null } }], value: "Mon" }] })).toMatch(/^component "root": value must be a list/);
    expect(refusal({ components: [{ component: { toString: null } }] })).toBe('component "root": component must name what it is, like component:"Text".');
  });
});

describe("a choice on a card", () => {
  const day = { id: "day", component: "ChoicePicker", label: "Which day?", options: [{ label: "Friday", description: "Quiet" }, "Saturday"] };
  const picksOne = (...components: unknown[]) => uiPickOne(shown({ components }))?.id;

  it("is the whole question when nothing else on the card is entered or sent", () => {
    expect(picksOne(day)).toBe("day");
    expect(picksOne({ component: "Text", text: "Dinner" }, day, { component: "Button", text: "Menu", action: { functionCall: { "@call": "openUrl", args: { url: "https://example.com" } } } })).toBe("day");
    expect(picksOne(day, { component: "Button", text: "Send" })).toBeUndefined();
    expect(picksOne(day, { component: "CheckBox", label: "Remind me" })).toBeUndefined();
    expect(picksOne({ ...day, variant: "multipleSelection" })).toBeUndefined();
    expect(picksOne({ ...day, displayStyle: "chips" })).toBe("day");
  });

  it("is no question when it filters something on the card", () => {
    const card = shown({ components: [{ ...day, value: { "@path": "/day" } }, { component: "Text", text: { "@path": "/day/0" } }] });
    expect([uiPickOne(card), uiTakesOwnWords(card, byId(card).day!), uiCannotSend(card)]).toEqual([undefined, false, false]);
  });

  it("takes the person's own words unless the bot says no", () => {
    const own = (extra: object, value: string[]) => uiInputWrite(shown({ components: [{ ...day, ...extra }] }), { componentId: "day", value });
    expect(own({}, ["Sunday"])).toEqual({ ok: true, value: { day: ["Sunday"] } });
    expect(own({}, ["  "]).ok).toBe(false);
    expect(own({ allowOther: false }, ["Sunday"]).ok).toBe(false);
    expect(readShowUi({ components: [{ ...day, displayStyle: "chips", allowOther: true }] })).toMatchObject({ ok: false });
  });

  it("reads well without the card, and says when nothing sends what is entered", () => {
    const card = shown({ components: [
      day, { component: "DayPicker", label: "Repeat", value: ["mon", "tue", "wed", "thu", "fri"] }, { component: "DateTimeInput", label: "Time", enableTime: true, value: "08:00" },
      { component: "Table", columns: [{ header: "Run", field: "run" }, { header: "Cost", field: "cost" }], rows: [{ run: "Mon", cost: 3 }] },
      { component: "Chart", type: "bar", title: "Cost", data: [{ day: "Mon", cost: 3 }], xField: "day", series: [{ field: "cost" }] },
      { component: "Progress", label: "Done", value: 0.4 },
    ] });
    expect(uiCardFallbackText(card)).toBe("Which day?\n- Friday\n- Saturday\nRepeat: Weekdays\nTime: 08:00\nRun | Cost\nMon | 3\nCost\nMon: 3\nDone 40%");
    expect(uiCannotSend(card)).toBe(true);
  });

  it("sends days of the week as a person says them, and only days", () => {
    const card = shown({ components: [{ id: "days", component: "DayPicker", label: "Days", value: ["sat", "sun"] }, { id: "set", component: "Button", text: "Set" }] });
    expect(uiCardAction({ v: 1, version: 1, ...card }, { cardId: "m1", componentId: "set" }, new Date(0))?.text).toBe("Set\nDays: Weekends");
    expect(uiInputWrite(card, { componentId: "days", value: ["someday"] }).ok).toBe(false);
  });

  it("sends only its own words from the way out", () => {
    const card = shown({ components: [{ component: "CheckBox", label: "Remind me", value: true }, { id: "set", component: "Button", text: "Set", variant: "primary" }, { id: "out", component: "Button", text: "Not now", variant: "borderless" }] });
    const sent = (componentId: string) => uiCardAction({ v: 1, version: 1, ...card }, { cardId: "m1", componentId }, new Date(0))?.text;
    expect(sent("set")).toBe("Set\nRemind me: yes");
    expect(sent("out")).toBe("Not now");
  });
});

describe("start values", () => {
  it("gives an input its own place when another input already uses the one named after it", () => {
    const card = shown({ components: [{ component: "TextField", label: "Name", value: { "@path": "/email" } }, { id: "email", component: "TextField", label: "Email" }] });
    expect(byId(card)).toMatchObject({ Name: { value: { "@path": "/email" } }, email: { value: { "@path": "/email_" } } });
    const nested = shown({ components: [{ component: "TextField", label: "City", value: { "@path": "/address/city" } }, { id: "address", component: "TextField", label: "Address" }] });
    expect(byId(nested).address!.value).toEqual({ "@path": "/address_" });
  });

  it("lets card data sent later win over a start value", () => {
    const card = shown({ messages: [{ updateComponents: { components: [{ id: "note", component: "TextField", label: "Note", value: "First" }] } }, { updateDataModel: { path: "/note", value: "Second" } }] });
    expect(card.dataModel).toEqual({ note: "Second" });
  });
});

describe("readUiUpdate", () => {
  const card = shown({ components: [
    { id: "tasks", component: "Column", children: [{ component: "CheckBox", label: "Milk", value: true }, { component: "CheckBox", label: "Bread" }] },
    { id: "note", component: "TextField", label: "Note", value: "Two litres" },
  ] });

  it("keeps each answer with its own question when the inputs move, and with its id when the words change", () => {
    const next = updated(card, { components: [
      { id: "tasks", component: "Column", children: [{ component: "CheckBox", label: "Bread" }, { component: "CheckBox", label: "Eggs" }, { component: "CheckBox", label: "Milk" }, { component: "Text", text: "Two left" }] },
      { id: "note", component: "TextField", label: "Anything else" },
    ] });
    expect(next.dataModel).toEqual({ Milk: true, note: "Two litres" });
    expect(byId(next).tasks!.children).toEqual(["Bread", "Eggs", "Milk", "tasks_4"]);
    expect(byId(next)).toMatchObject({ Milk: { value: { "@path": "/Milk" } }, note: { label: "Anything else", value: { "@path": "/note" } } });
  });

  it("refuses a new component that nothing on the card holds", () => {
    expect(readUiUpdate(card, { components: [{ id: "extra", component: "Text", text: "Extra" }] })).toMatchObject({ ok: false, error: expect.stringMatching(/^component "extra" is on no part of the card/) });
  });

  it("gives a question added in one place its own answer when another place already asks the same", () => {
    const both = shown({ components: [{ id: "billing", component: "Column", children: [{ component: "TextField", label: "City", value: "Paris" }] }, { id: "shipping", component: "Column", children: [] }] });
    const next = updated(both, { components: [{ id: "shipping", component: "Column", children: [{ component: "TextField", label: "City", value: "Rome" }] }] });
    expect(next.dataModel).toEqual({ City: "Paris", City_: "Rome" });
    const swapped = updated(next, { components: ["shipping", "billing"].map((id) => ({ id, component: "Column", children: [{ component: "TextField", label: "City" }] })) });
    expect([byId(swapped).billing!.children, byId(swapped).shipping!.children, swapped.dataModel]).toEqual([["City"], ["City_"], { City: "Paris", City_: "Rome" }]);
  });

  it("never takes the name of a component elsewhere on the card", () => {
    const next = updated(shown({ components: [{ id: "a_1", component: "Text", text: "Keep" }, { id: "a", component: "Column", children: [] }] }), { components: [{ id: "a", component: "Column", children: [{ component: "Text", text: "New" }] }] });
    expect(byId(next)).toMatchObject({ a_1: { text: "Keep" }, a_1_: { text: "New" }, a: { children: ["a_1_"] } });
  });

  it("asks for the id of what to change, and removes a card without naming its surface", () => {
    expect(readUiUpdate(card, { components: [{ component: "Text", text: "Loose" }] })).toEqual({ ok: false, error: "components[0]: needs the id of the component it replaces, or a new id." });
    expect(readUiUpdate(card, { messages: [{ deleteSurface: {} }] })).toEqual({ ok: true, value: "deleted" });
  });
});
