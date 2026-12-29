import { isRecord, type JsonValue } from "./json.ts";
import { UI_TAKO_CATALOG } from "./ui-card-functions.ts";
import { parseShowUi, parseUiUpdate, UI_INPUTS, uiChildIds, uiInputValueProblem, type UiCard, type UiComponent, type UiParse } from "./ui-card.ts";

type Loose = Record<string, unknown>;

const NEW_SURFACE = "card";

const picksNothing = (input: Loose) => input.component === "DateTimeInput" && input.enableDate !== true && input.enableTime !== true;

const isInput = (component: Loose) => typeof component.component === "string" && UI_INPUTS.has(component.component);

function withChildren(component: Loose, place: (child: unknown, index: number) => unknown): Loose {
  const placed = { ...component };
  const slots = component.component === "Modal" ? ["trigger", "content"] : ["child"];
  slots.forEach((slot, index) => { if (component[slot] !== undefined) placed[slot] = place(component[slot], index); });
  const { children, tabs } = component;
  if (Array.isArray(children)) placed.children = children.map(place);
  else if (isRecord(children) && children.componentId !== undefined) placed.children = { ...children, componentId: place(children.componentId, 0) };
  if (Array.isArray(tabs)) placed.tabs = tabs.map((tab, index) => (isRecord(tab) && tab.child !== undefined ? { ...tab, child: place(tab.child, index) } : tab));
  return placed;
}

interface WrittenIds {
  sent: Set<string>;
  pointedAt: Set<string>;
}

function collectIds(value: unknown, into: WrittenIds): void {
  if (typeof value === "string") into.pointedAt.add(value);
  else if (isRecord(value)) {
    if (typeof value.id === "string") into.sent.add(value.id);
    withChildren(value, (child) => collectIds(child, into));
  }
}

const componentLists = (messages: readonly unknown[]): unknown[][] => messages.flatMap((message) => {
  if (!isRecord(message)) return [];
  return [message.createSurface, message.updateComponents].flatMap((body) => (isRecord(body) && Array.isArray(body.components) ? [body.components] : []));
});

const overlaps = (path: string, other: unknown) => typeof other === "string" && (path === other || path.startsWith(`${other}/`) || other.startsWith(`${path}/`));

const pointerTo = (id: string) => `/${id.replaceAll("~", "~0").replaceAll("/", "~1")}`;

const fullOption = (option: unknown) => {
  if (typeof option === "string") return { label: option, value: option };
  return isRecord(option) && option.value === undefined && typeof option.label === "string" ? { ...option, value: option.label } : option;
};

function idsUnder(components: ReadonlyMap<string, UiComponent>, from: Iterable<string>, kept?: ReadonlySet<string>): Set<string> {
  const under = new Set<string>();
  const visit = (id: string): void => {
    const component = components.get(id);
    if (component) uiChildIds(component).filter((child) => !under.has(child) && !kept?.has(child)).forEach((child) => { under.add(child); visit(child); });
  };
  for (const id of from) visit(id);
  return under;
}

function repeatedIds(components: ReadonlyMap<string, UiComponent>): Set<string> {
  const repeated = new Set<string>();
  const visit = (id: string): void => {
    const component = components.get(id);
    if (!component || repeated.has(id)) return;
    repeated.add(id);
    uiChildIds(component).forEach(visit);
  };
  for (const component of components.values()) if (isRecord(component.children)) uiChildIds(component).forEach(visit);
  return repeated;
}

function startValue(input: Loose, isNew: boolean): unknown {
  if (input.value !== undefined) return input.component === "ChoicePicker" && typeof input.value === "string" ? [input.value] : input.value;
  return isNew && (input.component === "NumberStepper" || input.component === "Slider") ? input.min ?? 0 : undefined;
}

interface FullForm {
  messages: unknown;
  unnamed: ReadonlySet<string>;
}

function fullMessages(written: readonly unknown[], shown: UiCard | undefined): UiParse<FullForm> {
  const surfaceId = shown?.surfaceId ?? surfaceNamed(written) ?? NEW_SURFACE;
  const shownById = new Map((shown?.components ?? []).map((component) => [component.id, component]));
  const ids: WrittenIds = { sent: new Set(), pointedAt: new Set() };
  for (const list of componentLists(written)) for (const component of list) collectIds(component, ids);
  const taken = new Set(["root", ...ids.sent, ...ids.pointedAt]);
  const rewritten = idsUnder(shownById, ids.sent, ids.pointedAt);
  const unnamed = new Set<string>();
  const topLevel = componentLists(written).flat();
  const isWholeCard = !shown && topLevel.length === 1 && isRecord(topLevel[0]) && topLevel[0].id === undefined;

  const name = (wanted: string, mayReplace: (shown: UiComponent) => boolean): string => {
    let id = wanted;
    for (let before = shownById.get(id); taken.has(id) || (before && !mayReplace(before)); before = shownById.get(id)) id += "_";
    taken.add(id);
    return id;
  };
  const insideOf = (parent: string) => {
    const replaced = shownById.get(parent);
    const inside = new Set(replaced ? uiChildIds(replaced) : []);
    return (before: UiComponent) => inside.has(before.id);
  };
  const nameOf = (component: Loose, position: string, parent: string): string => {
    if (!isInput(component) || typeof component.label !== "string" || !component.label.trim()) return name(position, insideOf(parent));
    const asksTheSame = (before: UiComponent) => rewritten.has(before.id) && before.component === component.component && before.label === component.label;
    const replaced = shownById.get(parent);
    const here = (replaced ? uiChildIds(replaced) : []).find((id) => !taken.has(id) && shownById.has(id) && asksTheSame(shownById.get(id)!));
    return name(here ?? component.label.trim(), asksTheSame);
  };

  const open = (component: Loose, id: string): Loose[] => {
    const below: Loose[] = [];
    const inline = (child: unknown, index: number) => {
      if (!isRecord(child)) return child;
      const childId = typeof child.id === "string" ? child.id : nameOf(child, `${id}_${index + 1}`, id);
      below.push(...open(child, childId));
      return childId;
    };
    let whole: Loose = { ...component, id };
    if (component.component === "Button") {
      const { text, ...button } = whole;
      if (text !== undefined && button.child === undefined) button.child = { id: name(`${id}_label`, insideOf(id)), component: "Text", text };
      if (button.action === undefined) button.action = { event: { name: typeof text === "string" ? text : id } };
      whole = button;
    }
    if (component.component === "ChoicePicker" && Array.isArray(component.options)) whole.options = component.options.map(fullOption);
    return [withChildren(whole, inline), ...below];
  };
  const openList = (list: readonly unknown[]) => list.flatMap((component, index) => {
    if (!isRecord(component)) return [component];
    if (typeof component.id === "string") return open(component, component.id);
    if (shown) return [component];
    const id = isWholeCard ? "root" : nameOf(component, `root_${index + 1}`, "root");
    unnamed.add(id);
    return open(component, id);
  });
  const openBody = (body: unknown) => {
    if (!isRecord(body)) return body;
    return { surfaceId, ...body, ...(Array.isArray(body.components) ? { components: openList(body.components) } : {}) };
  };

  const messages: unknown[] = written.map((message) => {
    if (!isRecord(message)) return message;
    const bodies = Object.entries(message).filter(([kind]) => kind !== "version").map(([kind, body]) => [kind, openBody(body)] as const);
    return { version: "1.0", ...message, ...Object.fromEntries(bodies) };
  });
  const flat = componentLists(messages).flat().filter((component): component is Loose => isRecord(component) && typeof component.id === "string");
  if (!shown) {
    const first = messages[0];
    if (isRecord(first) && isRecord(first.createSurface)) first.createSurface = { catalogId: UI_TAKO_CATALOG, ...first.createSurface };
    else messages.unshift({ version: "1.0", createSurface: { surfaceId, catalogId: UI_TAKO_CATALOG } });
    if (flat.length && !flat.some((component) => component.id === "root")) {
      const inside = new Set(flat.flatMap((component) => uiChildIds(component as UiComponent)));
      const root = { id: "root", component: "Column", children: flat.map((component) => component.id as string).filter((id) => !inside.has(id)) };
      messages.push({ version: "1.0", updateComponents: { surfaceId, components: [root] } });
    }
  }

  const repeated = repeatedIds(new Map([...shownById, ...flat.map((component) => [component.id as string, component as UiComponent] as const)]));
  const boundPaths = [...shownById.values(), ...flat].flatMap((input) => (isInput(input) && isRecord(input.value) ? [input.value["@path"]] : []));
  const complete: unknown[] = [];
  for (const message of messages) {
    complete.push(message);
    for (const input of componentLists([message]).flat()) {
      if (isRecord(input) && input.component === "Button" && input.child === undefined) return { ok: false, error: `component "${String(input.id)}": Button needs text.` };
      if (!isRecord(input) || typeof input.id !== "string" || !isInput(input) || isRecord(input.value) || repeated.has(input.id)) continue;
      const before = shownById.get(input.id);
      const value = startValue(input, before === undefined);
      const problem = value === undefined || picksNothing(input) ? undefined : uiInputValueProblem(input as UiComponent, value);
      if (problem) return { ok: false, error: `component "${input.id}": value ${problem}.` };
      let path = before && isRecord(before.value) ? before.value["@path"] : undefined;
      if (typeof path !== "string") {
        path = pointerTo(input.id);
        while (boundPaths.some((other) => overlaps(path as string, other))) path += "_";
        boundPaths.push(path);
      }
      input.value = { "@path": path };
      if (value !== undefined) complete.push({ version: "1.0", updateDataModel: { surfaceId, path, value: value as JsonValue } });
    }
  }
  return { ok: true, value: { messages: complete, unnamed } };
}

function surfaceNamed(messages: readonly unknown[]): string | undefined {
  for (const message of messages) {
    const body = isRecord(message) ? Object.entries(message).find(([kind]) => kind !== "version")?.[1] : undefined;
    if (isRecord(body) && typeof body.surfaceId === "string") return body.surfaceId;
  }
  return undefined;
}

export interface UiCardInput {
  messages?: unknown;
  components?: unknown;
}

export const changesUiCard = ({ messages, components }: UiCardInput): boolean => components !== undefined || (messages !== undefined && !(Array.isArray(messages) && !messages.length));

function fullForm({ messages, components }: UiCardInput, shown: UiCard | undefined): UiParse<FullForm> {
  if (components === undefined) return Array.isArray(messages) ? fullMessages(messages, shown) : { ok: true, value: { messages: messages ?? [], unnamed: new Set() } };
  if (messages !== undefined) return { ok: false, error: "send components or messages, not both." };
  const wordless = Array.isArray(components) ? components.findIndex((component) => isRecord(component) && typeof component.id !== "string") : -1;
  if (shown && wordless >= 0) return { ok: false, error: `components[${wordless}]: needs the id of the component it replaces, or a new id.` };
  if (!Array.isArray(components) || !components.length) return { ok: false, error: "components: must be a non-empty list of components." };
  return fullMessages([{ updateComponents: { components } }], shown);
}

function undrawnProblem(card: UiCard, mustShow: (id: string) => boolean, shown?: UiCard): string | undefined {
  const components = new Map(card.components.map((component) => [component.id, component]));
  const drawn = idsUnder(components, ["root"]).add("root");
  const loose = card.components.find((component) => !drawn.has(component.id) && mustShow(component.id) && !shown?.components.includes(component));
  return loose && `component "${loose.id}" is on no part of the card, so it would not show. Send the component it goes in too, with "${loose.id}" among its children${shown ? "" : ", or leave out the id \"root\""}.`;
}

export function readShowUi(input: UiCardInput): UiParse<UiCard> {
  const full = fullForm(input, undefined);
  if (!full.ok) return full;
  const card = parseShowUi(full.value.messages);
  const undrawn = card.ok ? undrawnProblem(card.value, (id) => input.components !== undefined || full.value.unnamed.has(id)) : undefined;
  return undrawn ? { ok: false, error: undrawn } : card;
}

export function readUiUpdate(shown: UiCard, input: UiCardInput): UiParse<UiCard | "deleted"> {
  const full = fullForm(input, shown);
  if (!full.ok) return full;
  const card = parseUiUpdate(shown, full.value.messages);
  const undrawn = card.ok && card.value !== "deleted" && input.components !== undefined ? undrawnProblem(card.value, () => true, shown) : undefined;
  return undrawn ? { ok: false, error: undrawn } : card;
}
