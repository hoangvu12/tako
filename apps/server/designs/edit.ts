import type { Design, DesignNode, DesignNodeType, DesignStyle } from "../../../packages/shared/design/design.ts";
import type { DesignChange } from "../../../packages/shared/design/live.ts";
import { inWrittenOrder } from "../../../packages/shared/design/canvas-order.ts";
import { NEEDED, type DesignPlace } from "../../../packages/shared/design/properties.ts";
import { chooseFonts, type SheetOf } from "../../../packages/shared/design-drawing/font-choice.ts";
import type { BlockImages } from "./block-images.ts";
import { allowedFor, changesOf, fits, idleProblem, isNodeType, isProperty, isShareOfNothing, nameProblem, oneOf, placeOf, TYPES_OF_NODES } from "./check.ts";
import { iconNamed } from "./icons.ts";

export class NotAllowed extends Error {}

type SetByServer = "fonts" | "outline";
export type NestedNode = Omit<DesignNode, "children" | SetByServer> & { children?: Array<NestedNode | string> };

const CANVAS = "canvas";
const SHOWN_PROBLEMS = 5;
const SHOWN_CHARS = 60;
const MAX_LEVELS = 50;
const MAX_TEXT_CHARS = 10_000;
const tooLong = (chars: number) => `has a text of ${chars} characters. It takes at most ${MAX_TEXT_CHARS}: split it into several texts.`;
const TOO_DEEP = `is more than ${MAX_LEVELS} levels deep. Use fewer frames inside frames.`;
const MADE_BY_SERVER = /^[a-z]+\d+$/;

const NOT_IN_A_TEXT = "can't go in a text: only texts can.";

const isNothing = (value: unknown) => value === undefined || value === null;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const short = (value: unknown) => {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}...` : text;
};
const called = (type: DesignNodeType, name: unknown, text: unknown) => {
  const words = name ?? (type === "text" ? text : undefined);
  return words === undefined ? `${oneOf(type)} without a name` : `${type} ${short(words)}`;
};

const charsIn = (design: Design, { text = "", children = [] }: DesignNode): number =>
  children.reduce((chars, id) => chars + charsIn(design, design.nodes[id]!), text.length);

function idPrefixFor(revision: number): string {
  let left = revision, word = "";
  while (left > 0) {
    word = String.fromCharCode(97 + ((left - 1) % 26)) + word;
    left = Math.floor((left - 1) / 26);
  }
  return word;
}

export const revisionThatMade = (id: string): number =>
  [.../^[a-z]*/.exec(id)![0]].reduce((revision, letter) => revision * 26 + letter.charCodeAt(0) - 96, 0);

interface Problems { found: string[]; places: Set<DesignPlace> }
interface TextSoFar { chars: number }
interface Spot { level: number; parent: DesignNodeType | null; words: TextSoFar; where?: string }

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
    const id = this.#read(input, { level: this.#level(parent) + 1, parent: parent?.type ?? null, words: this.#wordsAround(parent) }, nodes, problems);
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
    const label = this.#label(node);
    const problems: Problems = { found: [], places: new Set() };
    const next: Record<string, unknown> = { ...node };
    const values = Object.entries(changes).filter(([key, value]) => {
      const refused = key === "type" ? "can't change its type. Delete it and insert another."
        : key === "children" ? "gets and loses children with Insert, Move and Delete."
        : key === "text" && value === null ? "needs a text. Delete the node to remove it."
        : key === "text" && node.type === "text" && node.children ? "says what the texts in it say. Change those."
        : null;
      if (refused) problems.found.push(`${label} ${refused}`);
      return !refused;
    });
    const words = this.#wordsAround(node);
    this.#set(next, values, { place: this.#place(node), label, words: { chars: words.chars - (node.text?.length ?? 0) } }, problems);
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
    if (parent?.type === "text" && node.type !== "text") throw new NotAllowed(`${this.#label(node)} ${NOT_IN_A_TEXT}`);
    for (let above: string | undefined = parent?.id; above; above = this.#parents.get(above)) {
      if (above === node.id) throw new NotAllowed(`${this.#label(node)} can't go inside itself.`);
    }
    if (this.#level(parent) + this.#levelsOf(node) > MAX_LEVELS) throw new NotAllowed(`${this.#label(node)} ${TOO_DEEP}`);
    if (parent?.type === "text" && this.#outermostText(parent) !== this.#outermostText(node)) {
      const chars = this.#wordsAround(parent).chars + charsIn(this.design, node);
      if (chars > MAX_TEXT_CHARS) throw new NotAllowed(`${this.#label(parent)} ${tooLong(chars)}`);
    }
    const from = this.#siblings(node.id);
    const to = parent ? parent.children! : this.design.screens;
    const at = this.#index(index, from === to ? to.length - 1 : to.length);
    const before = this.#place(node), after = placeOf(node.type, parent?.type ?? null);
    this.#touch(node.id);
    this.#drew(this.#parents.get(node.id), parent?.id, node.id);
    from.splice(from.indexOf(node.id), 1);
    to.splice(at, 0, node.id);
    if (parent) {
      this.#parents.set(node.id, parent.id);
      this.touched.delete(node.id);
    } else this.#parents.delete(node.id);
    if (before !== after) for (const key of Object.keys(node).filter(isProperty)) {
      if (!fits(key, after) || isShareOfNothing(key, node[key], after) || key === "left" || key === "top") delete node[key];
    }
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
    if (id === null || id === CANVAS) return inWrittenOrder(this.design).map((screen) => nested(this.design, screen, depth ?? Infinity));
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

  #place(node: DesignNode): DesignPlace {
    const parent = this.#parents.get(node.id);
    return placeOf(node.type, parent ? this.design.nodes[parent]!.type : null);
  }

  #outermostText(text: DesignNode): DesignNode {
    const parent = this.design.nodes[this.#parents.get(text.id) ?? ""];
    return parent?.type === "text" ? this.#outermostText(parent) : text;
  }

  #wordsAround(node: DesignNode | null): TextSoFar {
    return { chars: node?.type === "text" ? charsIn(this.design, this.#outermostText(node)) : 0 };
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
    if (!parent.children) throw new NotAllowed(`${this.#label(parent)} can't hold other nodes. The parent is a frame's id, a text made of texts, or "canvas" for a Screen.`);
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

  #read(input: unknown, { level, parent, words, where = "the node" }: Spot, nodes: DesignNode[], problems: Problems): string | null {
    if (!isRecord(input)) {
      problems.found.push(`${where} is ${short(input)}, not a node such as { type: "text", text: "Hello" }.`);
      return null;
    }
    const { type, id: given, children, ...rest } = input;
    if (!isNodeType(type)) {
      problems.found.push(`${where} has ${type === undefined ? "no type" : `type: ${short(type)}`}. It takes ${TYPES_OF_NODES}.`);
      return null;
    }
    const name = called(type, input.name, input.text);
    const label = !parent || where === "the node" ? name : `${name} (${where})`;
    if (level > MAX_LEVELS) {
      problems.found.push(`${label} ${TOO_DEEP}`);
      return null;
    }
    const place = placeOf(type, parent);
    const parts = type === "frame" ? children ?? [] : type === "text" && !isNothing(children) ? children : undefined;
    const problem = (what: string) => problems.found.push(`${label} ${what}`);
    if (!parent && type !== "frame") problem("can't lie on the Canvas. Put it in a frame there, a Screen.");
    if (parent === "text" && type !== "text") problem(NOT_IN_A_TEXT);
    if (type === "text" && isNothing(input.text) && !(Array.isArray(parts) && parts.length)) problem("has no text. A text node needs one, as a string, or texts as its children.");
    if (type === "text" && !isNothing(input.text) && parts) problem("has a text and children. Put all its words in the children, each a text.");
    if (parts && !Array.isArray(parts)) problem(`has children: ${short(parts)}. It takes a list of nodes.`);
    if (type !== "frame" && type !== "text" && !isNothing(children)) problem("has children. Only a frame and a text hold other nodes.");
    for (const needed of NEEDED[place] ?? []) if (isNothing(input[needed])) problem(`has no ${needed}. It needs one.`);

    const id = `${this.#idPrefix}${++this.#made}`;
    const node: Record<string, unknown> = { id, type };
    nodes.push(node as unknown as DesignNode);
    const madeUpId = typeof given === "string" && !MADE_BY_SERVER.test(given);
    const values = Object.entries({ ...(madeUpId ? { id: given } : {}), ...rest }).filter(([, value]) => value !== null);
    this.#set(node, values, { place, label, words }, problems);
    if (parts) node.children = (Array.isArray(parts) ? parts : []).map((child, index) =>
      this.#read(child, { level: level + 1, parent: type, words: type === "text" ? words : { chars: 0 }, where: `children[${index}] of ${name}` }, nodes, problems));
    return id;
  }

  #set(node: Record<string, unknown>, values: Array<[key: string, value: unknown]>, { place, label, words }: { place: DesignPlace; label: string; words: TextSoFar }, problems: Problems): void {
    const problem = (what: string) => problems.found.push(`${label} ${what}`);
    const holdsWords = place === "text" || place === "innerText";
    for (const [key, value] of values) {
      if (key === "text" && !holdsWords) problem("has a text of its own. Put it in a text node among its children.");
      else if (key === "name" || key === "text") {
        if (value === null) delete node[key];
        else if (typeof value !== "string" && typeof value !== "number") problem(`has ${key}: ${short(value)}. It takes a string.`);
        else node[key] = String(value);
        if (key !== "text") continue;
        words.chars += String(value).length;
        if (words.chars > MAX_TEXT_CHARS) problem(tooLong(words.chars));
      } else {
        const wrongName = nameProblem(key, place);
        const changed = wrongName ?? changesOf(key, value, node, place, this.images);
        if (wrongName?.listAllowed) problems.places.add(place);
        if ("problem" in changed) problem(changed.problem);
        else for (const [property, next] of Object.entries(changed.changes)) {
          if (next === undefined) delete node[property];
          else node[property] = next;
          if (property === "icon") node.outline = iconNamed(String(next))!.outline;
        }
      }
    }
    const idle = new Map<string, string[]>();
    for (const property of Object.keys(node).filter(isProperty)) {
      const why = idleProblem(property, node, place);
      if (why) idle.set(why, [...idle.get(why) ?? [], JSON.stringify(property)]);
    }
    for (const [why, properties] of idle) problem(`${why} ${properties.join(", ")}.`);
  }
}

export function nested(design: Design, id: string, depth: number): NestedNode {
  const { children, fonts: _fonts, outline: _outline, ...node } = design.nodes[id]! as DesignNode & DesignStyle;
  if (!children) return node;
  return { ...node, children: depth > 0 ? children.map((child) => nested(design, child, depth - 1)) : children };
}
