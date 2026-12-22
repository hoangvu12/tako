import type { Design, DesignNode, DesignNodeType, DesignStyle } from "../../../packages/shared/design/design.ts";
import type { DesignChange } from "../../../packages/shared/design/live.ts";
import type { DesignProperty } from "../../../packages/shared/design/properties.ts";
import { chooseFonts, type SheetOf } from "../../../packages/shared/design-drawing/font-choice.ts";
import { allowedFor, checkedValue, fits, isNodeType, isProperty, nameProblem, neededBy, oneOf, placeOf, type NodePlace } from "./check.ts";
import { iconNamed } from "./icons.ts";
import type { BlockImages } from "./media-values.ts";

export class NotAllowed extends Error {}

type SetByServer = "fonts" | "outline";
export type NestedNode = Omit<DesignNode, "children" | SetByServer> & { children?: Array<NestedNode | string> };

const CANVAS = "canvas";
const SHOWN_PROBLEMS = 5;
const SHOWN_CHARS = 60;
const MAX_LEVELS = 50;
const MAX_TEXT_CHARS = 10_000;
const TOO_DEEP = `is more than ${MAX_LEVELS} levels deep. Use fewer frames inside frames.`;
const MADE_BY_SERVER = /^[a-z]+\d+$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const short = (value: unknown) => {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}...` : text;
};
const called = (type: DesignNodeType, name: unknown, text: unknown) => {
  const words = name ?? (type === "text" ? text : undefined);
  return words === undefined ? `${oneOf(type)} without a name` : `${type} ${short(words)}`;
};

function idPrefixFor(revision: number): string {
  let left = revision, word = "";
  while (left > 0) {
    word = String.fromCharCode(97 + ((left - 1) % 26)) + word;
    left = Math.floor((left - 1) / 26);
  }
  return word;
}

interface Problems { found: string[]; places: Set<NodePlace> }

export class DesignEdit {
  readonly design: Design;
  readonly images: BlockImages;
  readonly touched = new Set<string>();
  changed = false;
  readonly #drawn = new Set<string>();
  readonly #before: { nodes: ReadonlySet<string>; screens: string };
  readonly #parents = new Map<string, string>();
  readonly #idPrefix: string;
  #made = 0;

  constructor(design: Design, images: BlockImages) {
    this.design = design;
    this.images = images;
    this.#before = { nodes: new Set(Object.keys(design.nodes)), screens: String(design.screens) };
    this.#idPrefix = idPrefixFor(design.revision + 1);
    for (const node of Object.values(design.nodes)) for (const child of node.children ?? []) this.#parents.set(child, node.id);
  }

  chooseFonts(sheetOf: SheetOf): { unread: string[] } {
    const { changed, unread } = chooseFonts(this.design, sheetOf);
    this.#drew(...changed);
    return { unread };
  }

  change(): DesignChange {
    const { nodes, screens } = this.design;
    const drawn = [...this.#drawn].filter((id) => nodes[id] || this.#before.nodes.has(id));
    return {
      nodes: Object.fromEntries(drawn.map((id) => [id, nodes[id] ?? null])),
      ...(String(screens) === this.#before.screens ? {} : { screens }),
    };
  }

  insert(parentId: unknown, input: unknown, index: unknown): string {
    const parent = this.#parent(parentId);
    const siblings = parent ? parent.children! : this.design.screens;
    const at = this.#index(index, siblings.length);
    const problems: Problems = { found: [], places: new Set() };
    const nodes: DesignNode[] = [];
    const id = this.#read(input, { level: this.#level(parent) + 1, where: "the node" }, nodes, problems);
    this.#refuse(problems);
    this.#drew(parent?.id);
    for (const node of nodes) {
      this.#drew(node.id);
      this.design.nodes[node.id] = node;
      for (const child of node.children ?? []) this.#parents.set(child, node.id);
    }
    siblings.splice(at, 0, id!);
    if (parent) this.#parents.set(id!, parent.id);
    this.#touch(id!);
    return id!;
  }

  update(id: unknown, changes: unknown): void {
    const node = this.#node(id);
    if (!isRecord(changes)) throw new NotAllowed(`the changes are ${short(changes)}. Give an object, such as { gap: 12 }.`);
    const place = placeOf(node.type, !this.#parents.has(node.id));
    const label = this.#label(node);
    const problems: Problems = { found: [], places: new Set() };
    const next: Record<string, unknown> = { ...node };
    for (const [key, value] of Object.entries(changes)) {
      if (key === "type") problems.found.push(`${label} can't change its type. Delete it and insert another.`);
      else if (key === "children") problems.found.push(`${label} gets and loses children with Insert, Move and Delete.`);
      else if (key === "text" && value === null) problems.found.push(`${label} needs a text. Delete the node to remove it.`);
      else this.#set(next, key, value, place, label, problems);
    }
    this.#refuse(problems);
    if (Object.keys({ ...next, ...node }).every((key) => next[key] === (node as Record<string, unknown>)[key])) return;
    this.design.nodes[node.id] = next as DesignNode;
    this.#drew(node.id);
    this.#touch(node.id);
  }

  move(id: unknown, parentId: unknown, index: unknown): void {
    const node = this.#node(id);
    const parent = this.#parent(parentId);
    if (!parent && node.type !== "frame") throw new NotAllowed(`${this.#label(node)} can't lie on the Canvas. Put it in a frame there, a Screen.`);
    for (let above: string | undefined = parent?.id; above; above = this.#parents.get(above)) {
      if (above === node.id) throw new NotAllowed(`${this.#label(node)} can't go inside itself.`);
    }
    if (this.#level(parent) + this.#levelsOf(node) > MAX_LEVELS) throw new NotAllowed(`${this.#label(node)} ${TOO_DEEP}`);
    const from = this.#siblings(node.id);
    const to = parent ? parent.children! : this.design.screens;
    const at = this.#index(index, from === to ? to.length - 1 : to.length);
    this.#touch(node.id);
    this.#drew(this.#parents.get(node.id), parent?.id, node.id);
    from.splice(from.indexOf(node.id), 1);
    to.splice(at, 0, node.id);
    if (parent) {
      this.#parents.set(node.id, parent.id);
      for (const key of Object.keys(node)) if (isProperty(key) && !fits(key, placeOf(node.type, false))) delete node[key];
      this.touched.delete(node.id);
    } else this.#parents.delete(node.id);
    this.#touch(node.id);
  }

  delete(id: unknown): void {
    const node = this.#node(id);
    this.#touch(node.id);
    this.#drew(this.#parents.get(node.id));
    const siblings = this.#siblings(node.id);
    siblings.splice(siblings.indexOf(node.id), 1);
    this.touched.delete(node.id);
    const gone = [node.id];
    for (let next = gone.pop(); next; next = gone.pop()) {
      gone.push(...this.design.nodes[next]!.children ?? []);
      delete this.design.nodes[next];
      this.#drew(next);
      this.#parents.delete(next);
    }
  }

  get(id: unknown, depth: unknown): NestedNode | NestedNode[] {
    if (depth !== null && (typeof depth !== "number" || !Number.isInteger(depth) || depth < 0)) throw new NotAllowed(`the depth is ${short(depth)}. It takes a whole number, 0 or more.`);
    if (id === null || id === CANVAS) return this.design.screens.map((screen) => nested(this.design, screen, depth ?? Infinity));
    return nested(this.design, this.#node(id).id, depth ?? Infinity);
  }

  #drew(...ids: Array<string | undefined>): void {
    for (const id of ids) if (id) this.#drawn.add(id);
  }

  #touch(id: string): void {
    let screen = id;
    for (let above = this.#parents.get(screen); above; above = this.#parents.get(screen)) screen = above;
    this.touched.add(screen);
    this.changed = true;
  }

  #level(node: DesignNode | null): number {
    let level = 0;
    for (let id = node?.id; id; id = this.#parents.get(id)) level += 1;
    return level;
  }

  #levelsOf({ children = [] }: DesignNode): number {
    return 1 + Math.max(0, ...children.map((id) => this.#levelsOf(this.design.nodes[id]!)));
  }

  #siblings(id: string): string[] {
    const parent = this.#parents.get(id);
    return parent ? this.design.nodes[parent]!.children! : this.design.screens;
  }

  #label(node: DesignNode): string {
    return `${called(node.type, node.name, node.text)} (${node.id})`;
  }

  #node(id: unknown): DesignNode {
    if (typeof id === "string" && Object.hasOwn(this.design.nodes, id)) return this.design.nodes[id]!;
    const named = Object.values(this.design.nodes).find((node) => node.name === id);
    throw new NotAllowed(`there is no node with the id ${short(id)}.${named ? ` The ${named.type} with that name has the id ${JSON.stringify(named.id)}.` : " Get() returns the Screens with every node's id."}`);
  }

  #parent(id: unknown): DesignNode | null {
    if (id === CANVAS) return null;
    const parent = this.#node(id);
    if (parent.type !== "frame") throw new NotAllowed(`${this.#label(parent)} can't hold other nodes. The parent is a frame's id, or "canvas" for a Screen.`);
    return parent;
  }

  #index(index: unknown, count: number): number {
    if (index === null) return count;
    if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index <= count) return index;
    throw new NotAllowed(`the index is ${short(index)}. It takes ${count ? `0 to ${count}` : "0"}; without it the node goes last.`);
  }

  #refuse({ found, places }: Problems): void {
    if (!found.length) return;
    const more = found.length > SHOWN_PROBLEMS ? [`and ${found.length - SHOWN_PROBLEMS} more like these.`] : [];
    throw new NotAllowed([...found.slice(0, SHOWN_PROBLEMS), ...more, ...[...places].map(allowedFor)].join("\n"));
  }

  #read(input: unknown, { level, where }: { level: number; where: string }, nodes: DesignNode[], problems: Problems): string | null {
    if (!isRecord(input)) {
      problems.found.push(`${where} is ${short(input)}, not a node such as { type: "text", text: "Hello" }.`);
      return null;
    }
    const { type, id: given, children, ...rest } = input;
    if (!isNodeType(type)) {
      problems.found.push(`${where} has ${type === undefined ? "no type" : `type: ${short(type)}`}. It takes "frame", "text", "image", "icon" or "path".`);
      return null;
    }
    const onCanvas = level === 1;
    const name = called(type, input.name, input.text);
    const label = onCanvas || where === "the node" ? name : `${name} (${where})`;
    if (level > MAX_LEVELS) {
      problems.found.push(`${label} ${TOO_DEEP}`);
      return null;
    }
    if (onCanvas && type !== "frame") problems.found.push(`${label} can't lie on the Canvas. Put it in a frame there, a Screen.`);
    if (type === "text" && (input.text === undefined || input.text === null)) problems.found.push(`${label} has no text. A text node needs one, as a string.`);
    for (const needed of neededBy(type)) if (input[needed] === undefined || input[needed] === null) problems.found.push(`${label} has no ${needed}. It needs one.`);
    if (type !== "frame" && children !== undefined) problems.found.push(`${label} has children. Only a frame holds other nodes.`);
    const place = placeOf(type, onCanvas);
    const id = `${this.#idPrefix}${++this.#made}`;
    const node: Record<string, unknown> = { id, type };
    nodes.push(node as unknown as DesignNode);
    const madeUpId = typeof given === "string" && !MADE_BY_SERVER.test(given);
    if (madeUpId) this.#set(node, "id", given, place, label, problems);
    for (const [key, value] of Object.entries(rest)) if (value !== null) this.#set(node, key, value, place, label, problems);
    if (type !== "frame") return id;
    if (children !== undefined && !Array.isArray(children)) problems.found.push(`${label} has children: ${short(children)}. It takes a list of nodes.`);
    node.children = (Array.isArray(children) ? children : [])
      .map((child, index) => this.#read(child, { level: level + 1, where: `children[${index}] of ${name}` }, nodes, problems));
    return id;
  }

  #set(node: Record<string, unknown>, key: string, value: unknown, place: NodePlace, label: string, problems: Problems): void {
    if (key === "name" || (key === "text" && place === "text")) {
      if (value === null) delete node[key];
      else if (key === "text" && String(value).length > MAX_TEXT_CHARS) problems.found.push(`${label} has a text of ${String(value).length} characters. It takes at most ${MAX_TEXT_CHARS}: split it into several texts.`);
      else if (typeof value === "string" || typeof value === "number") node[key] = String(value);
      else problems.found.push(`${label} has ${key}: ${short(value)}. It takes a string.`);
      return;
    }
    if (key === "text") {
      problems.found.push(`${label} has a text of its own. Put it in a text node among its children.`);
      return;
    }
    const wrongName = nameProblem(key, place);
    if (wrongName) {
      problems.found.push(`${label} ${wrongName}`);
      problems.places.add(place);
      return;
    }
    if (value === null) {
      if (neededBy(node.type as DesignNodeType).includes(key)) problems.found.push(`${label} needs its ${key}. Delete the node to remove it.`);
      else delete node[key];
      return;
    }
    const checked = checkedValue(key as DesignProperty, value, this.images);
    if ("problem" in checked) return void problems.found.push(`${label} ${checked.problem}`);
    node[key] = checked.value;
    if (key === "icon") node.outline = iconNamed(String(checked.value))!.outline;
  }
}

export function nested(design: Design, id: string, depth: number): NestedNode {
  const { children, fonts: _fonts, outline: _outline, ...node } = design.nodes[id]! as DesignNode & DesignStyle;
  if (!children) return node;
  return { ...node, children: depth > 0 ? children.map((child) => nested(design, child, depth - 1)) : children };
}
