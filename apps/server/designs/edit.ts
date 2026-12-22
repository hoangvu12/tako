import { isDeepStrictEqual } from "node:util";
import type { Design, DesignNode, DesignNodeType } from "../../../packages/shared/design/design.ts";
import type { DesignChange } from "../../../packages/shared/design/live.ts";
import { inWrittenOrder } from "../../../packages/shared/design/canvas-order.ts";
import { isProperty, NEEDED, type DesignPlace } from "../../../packages/shared/design/properties.ts";
import type { SheetOf } from "../../../packages/shared/design-drawing/font-choice.ts";
import type { BlockImages } from "./block-images.ts";
import { allowedFor, fits, isNodeType, isShareOfNothing, list, meant, placeOf, TYPES_OF_NODES, type Known } from "./check.ts";
import { createDifferences } from "./differences.ts";
import { variablesAfter } from "./named-values.ts";
import { called, isNothing, isRecord, MAX_TEXT_CHARS, setValues, short, tooLong, type Problems, type TextSoFar } from "./node-values.ts";
import { drawnFor, isPlacement, nested, partsIn, usesIn, withNode, withoutDifferencesFor, type NestedNode } from "./parts.ts";
import { chooseShownFonts } from "./shown-fonts.ts";

export class NotAllowed extends Error {}

const CANVAS = "canvas", PARTS = "parts", VARIABLES = "variables";
const SHOWN_PROBLEMS = 5;
const MAX_LEVELS = 50;
const TOO_DEEP = `is more than ${MAX_LEVELS} levels deep. Use fewer frames inside frames.`;
const MADE_BY_SERVER = /^[a-z]+\d+(?:-[a-z]+\d+)*$/;

const NO_PROBLEMS: Problems = { found: [], places: new Set() };
const NOT_IN_A_TEXT = "can't go in a text: only texts can.";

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

export const revisionThatMade = (id: string): number => Math.max(...id.split("-").map((made) =>
  [.../^[a-z]*/.exec(made)![0]].reduce((revision, letter) => revision * 26 + letter.charCodeAt(0) - 96, 0)));

interface Spot { level: number; parent: DesignNodeType | null; insidePart?: string; words: TextSoFar; where?: string }

export class DesignEdit {
  readonly design: Design;
  readonly images: BlockImages;
  changed = false;
  readonly #touched = new Set<string>();
  readonly #touchedInParts = new Set<string>();
  readonly #drawn = new Set<string>();
  readonly #before: { nodes: ReadonlySet<string>; screens: string; parts: string; variables: Design["variables"] };
  readonly #parents = new Map<string, string>();
  readonly #idPrefix: string;
  #made = 0;

  constructor(design: Design, images: BlockImages) {
    this.design = design;
    this.images = images;
    this.#before = { nodes: new Set(Object.keys(design.nodes)), screens: String(design.screens), parts: String(design.parts ?? []), variables: design.variables };
    this.#idPrefix = idPrefixFor(design.revision + 1);
    for (const node of Object.values(design.nodes)) for (const child of node.children ?? []) this.#parents.set(child, node.id);
  }

  chooseFonts(sheetOf: SheetOf): { unread: string[] } {
    const { changed, unread } = chooseShownFonts(this.design, sheetOf);
    this.#drew(...changed);
    return { unread };
  }

  change(): DesignChange {
    const { nodes, screens, parts, variables } = this.design;
    const drawn = [...this.#drawn].filter((id) => nodes[id] || this.#before.nodes.has(id));
    return {
      nodes: Object.fromEntries(drawn.map((id) => [id, nodes[id] ?? null])),
      ...(String(screens) === this.#before.screens ? {} : { screens }),
      ...(String(parts ?? []) === this.#before.parts ? {} : { parts }),
      ...(variables === this.#before.variables ? {} : { variables }),
    };
  }

  touchedScreens(): string[] {
    const uses = usesIn(this.design);
    return this.design.screens.filter((id) => this.#touched.has(id) || (this.#touchedInParts.size > 0 && [...uses(id)].some((used) => this.#touchedInParts.has(used))));
  }

  setVariables(given: unknown): void {
    const { variables, changed, problems } = variablesAfter(this.design, given, this.images, (id) => this.#label(this.design.nodes[id]!));
    this.#refuse({ found: problems, places: new Set() });
    if (!changed.length) return;
    this.design.variables = variables;
    this.changed = true;
    for (const name of changed) this.#touchedInParts.add(name);
  }

  insert(parentId: unknown, input: unknown, index: unknown): string {
    const isPart = parentId === PARTS;
    const parent = isPart ? null : this.#parent(parentId);
    const siblings = isPart ? this.design.parts ??= [] : parent ? parent.children! : this.design.screens;
    const at = this.#index(index, siblings.length);
    const problems: Problems = { found: [], places: new Set() };
    const nodes: DesignNode[] = [];
    if (isPart && isRecord(input)) problems.found.push(...this.#partNameProblems(input.name));
    const spot = { level: this.#deepestLevel(parent) + 1, parent: isPart ? "frame" as const : parent?.type ?? null, insidePart: parent ? this.#partAround(parent.id) : undefined, words: this.#wordsAround(parent) };
    const id = this.#read(input, spot, nodes, problems);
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
    const [placement, ...inside] = this.#placementAndIdsInside(id);
    if (placement) return this.update(placement, { changes: inside.reduceRight<unknown>((given, inner, at) => ({ [inner]: at === inside.length - 1 ? given : { changes: given } }), changes) });
    const node = this.#node(id);
    if (!isRecord(changes)) throw new NotAllowed(`the changes are ${short(changes)}. Give an object, such as { gap: 12 }.`);
    const label = this.#label(node);
    const problems: Problems = { found: [], places: new Set() };
    const values = Object.entries(changes).filter(([key, value]) => {
      const refused = key === "type" ? "can't change its type. Delete it and insert another."
        : key === "part" && isPlacement(node) ? "can't change its part. Delete it and insert a placement of the other one."
        : key === "children" ? isPlacement(node) ? "shows the children of its part. Change them there, or say what looks different in changes." : "gets and loses children with Insert, Move and Delete."
        : key === "text" && value === null && !isPlacement(node) ? "needs a text. Delete the node to remove it."
        : null;
      if (refused) problems.found.push(`${label} ${refused}`);
      return !refused;
    });
    if (this.#isPart(node.id) && "name" in changes) problems.found.push(...this.#partNameProblems(changes.name, node.id));
    const next = isPlacement(node) ? this.#placement(node, Object.fromEntries(values), { place: this.#place(node), label }, problems) : { ...node };
    if (!isPlacement(node)) {
      const words = this.#wordsAround(node);
      setValues(next, values, { place: this.#place(node), label, words: { chars: words.chars - (node.text?.length ?? 0) } }, this.#known, problems);
    }
    this.#refuse(problems);
    if (isDeepStrictEqual(next, node)) return;
    this.design.nodes[node.id] = next;
    this.#drew(node.id);
    this.#touch(node.id);
  }

  move(id: unknown, parentId: unknown, index: unknown): void {
    const node = this.#node(id);
    if (this.#isPart(node.id)) throw new NotAllowed(`${this.#label(node)} is a Shared part, which lies nowhere on the Canvas. Insert placements of it: { type: "part", part: ${short(node.name)} }.`);
    if (parentId === PARTS) throw new NotAllowed(`${this.#label(node)} can't become a Shared part with Move. Insert the part in "parts", then put a placement of it here.`);
    const parent = this.#parent(parentId);
    if (!parent && node.type !== "frame") throw new NotAllowed(`${this.#label(node)} can't lie on the Canvas. Put it in a frame there, a Screen.`);
    if (parent?.type === "text" && this.#drawnType(node) !== "text") throw new NotAllowed(`${this.#label(node)} ${NOT_IN_A_TEXT}`);
    for (let above: string | undefined = parent?.id; above; above = this.#parents.get(above)) {
      if (above === node.id) throw new NotAllowed(`${this.#label(node)} can't go inside itself.`);
    }
    const insidePart = parent ? this.#partAround(parent.id) : undefined, leavesPart = this.#partAround(node.id) !== insidePart;
    if (insidePart && usesIn(this.design)(node.id).has(insidePart)) throw new NotAllowed(`${this.#label(node)} ${this.#insideItself(insidePart)}`);
    if (this.#deepestLevel(parent) + this.#levelsOf(node) > MAX_LEVELS) throw new NotAllowed(`${this.#label(node)} ${TOO_DEEP}`);
    if (parent?.type === "text" && this.#outermostText(parent) !== this.#outermostText(node)) {
      const chars = this.#wordsAround(parent).chars + charsIn(this.design, node);
      if (chars > MAX_TEXT_CHARS) throw new NotAllowed(`${this.#label(parent)} ${tooLong(chars)}`);
    }
    const from = this.#siblings(node.id);
    const to = parent ? parent.children! : this.design.screens;
    const at = this.#index(index, from === to ? to.length - 1 : to.length);
    const before = this.#place(node), after = placeOf(this.#drawnType(node), parent?.type ?? null);
    this.#touch(node.id);
    if (leavesPart) this.#forgetDifferencesFor(node.id);
    this.#drew(this.#parents.get(node.id), parent?.id, node.id);
    from.splice(from.indexOf(node.id), 1);
    to.splice(at, 0, node.id);
    if (parent) {
      this.#parents.set(node.id, parent.id);
      this.#touched.delete(node.id);
    } else this.#parents.delete(node.id);
    if (before !== after) for (const key of Object.keys(node).filter(isProperty)) {
      if (!fits(key, after) || isShareOfNothing(key, node[key], after) || key === "left" || key === "top") delete node[key];
    }
    this.#touch(node.id);
  }

  delete(id: unknown): void {
    const node = this.#node(id);
    const placed = this.#placementsOf(node.id).map(({ id: placement }) => `${placement} in ${this.#whereIs(placement)}`), more = placed.length - SHOWN_PROBLEMS;
    if (placed.length) throw new NotAllowed(`${this.#label(node)} is a Shared part that is still placed: ${list(more > 0 ? [...placed.slice(0, SHOWN_PROBLEMS), `${more} more`] : placed, "and")}. Delete ${placed.length > 1 ? "those" : "that"} first.`);
    this.#touch(node.id);
    this.#forgetDifferencesFor(node.id);
    this.#drew(this.#parents.get(node.id));
    const siblings = this.#siblings(node.id);
    siblings.splice(siblings.indexOf(node.id), 1);
    this.#touched.delete(node.id);
    const gone = [node.id];
    for (let next = gone.pop(); next; next = gone.pop()) {
      gone.push(...this.design.nodes[next]!.children ?? []);
      delete this.design.nodes[next];
      this.#drew(next);
      this.#parents.delete(next);
    }
  }

  get(id: unknown, depth: unknown): NestedNode | NestedNode[] | Design["variables"] {
    if (depth !== null && (typeof depth !== "number" || !Number.isInteger(depth) || depth < 0)) throw new NotAllowed(`the depth is ${short(depth)}. It takes a whole number, 0 or more.`);
    const all = (ids: readonly string[]) => ids.map((each) => nested(this.design, each, depth ?? Infinity));
    if (id === null || id === CANVAS) return all(inWrittenOrder(this.design));
    if (id === PARTS) return all(this.design.parts ?? []);
    if (id === VARIABLES) return this.design.variables ?? {};
    const inside = typeof id === "string" && this.#placementAndIdsInside(id).length ? withNode(this.design, id) : null;
    return inside ? nested(inside, id as string, depth ?? Infinity) : nested(this.design, this.#node(id).id, depth ?? Infinity);
  }

  toPicture(id: unknown): string | null {
    if (id === null || id === CANVAS) return null;
    if (typeof id === "string" && this.#placementAndIdsInside(id).length && withNode(this.design, id)) return id;
    const node = this.#node(id), part = this.#partAround(node.id);
    if (part) throw new NotAllowed(`${this.#label(node)} is in a Shared part, which lies nowhere on the Canvas. Take a picture of a placement of it.`);
    return node.id;
  }

  #drew(...ids: Array<string | undefined>): void {
    for (const id of ids) if (id) this.#drawn.add(id);
  }

  #touch(id: string): void {
    const top = this.#topOf(id);
    (this.#isPart(top) ? this.#touchedInParts : this.#touched).add(top);
    this.changed = true;
  }

  #isPart(id: string): boolean {
    return this.design.parts?.includes(id) ?? false;
  }

  #placementsOf(part: string): DesignNode[] {
    return this.#isPart(part) ? Object.values(this.design.nodes).filter((node) => node.part === part) : [];
  }

  #topOf(id: string): string {
    const above = this.#parents.get(id);
    return above ? this.#topOf(above) : id;
  }

  #partAround(id: string): string | undefined {
    const top = this.#topOf(id);
    return this.#isPart(top) ? top : undefined;
  }

  #whereIs(id: string): string {
    const top = this.design.nodes[this.#topOf(id)]!;
    return top.name === undefined ? top.id : `${short(top.name)} (${top.id})`;
  }

  get #known(): Known {
    return { images: this.images, variables: this.design.variables ?? {} };
  }

  #drawnType(node: DesignNode) {
    return drawnFor(this.design, node).type;
  }

  #placementAndIdsInside(id: unknown): string[] {
    const path = typeof id === "string" ? id.split("-") : [], outer = this.design.nodes[path[0]!];
    return path.length > 1 && outer && isPlacement(outer) ? path : [];
  }

  #partNameProblems(name: unknown, id?: string): string[] {
    if (typeof name !== "string" || !name.trim()) return ["a Shared part needs a name, which its placements go by."];
    const same = partsIn(this.design).find((part) => part.name === name && part.id !== id);
    return same ? [`there is a Shared part with the name ${short(name)} already, ${same.id}. Change that one, or give this one another name.`] : [];
  }

  #insideItself(part: string): string {
    return `can't go in the Shared part ${short(this.design.nodes[part]!.name)}, which it shows itself: a part can't be inside itself.`;
  }

  #forgetDifferencesFor(id: string): void {
    if (!this.#partAround(id)) return;
    const gone = new Set<string>();
    const add = (one: string): void => { gone.add(one); this.design.nodes[one]!.children?.forEach(add); };
    add(id);
    for (const node of Object.values(this.design.nodes)) {
      if (!node.changes) continue;
      const changes = withoutDifferencesFor(gone, node.changes);
      if (isDeepStrictEqual(changes, node.changes)) continue;
      this.design.nodes[node.id] = { ...node, changes };
      this.#drew(node.id);
    }
  }

  #deepestLevel(node: DesignNode | null): number {
    if (!node) return 0;
    const parent = this.#parents.get(node.id);
    if (parent) return this.#deepestLevel(this.design.nodes[parent]!) + 1;
    return Math.max(1, ...this.#placementsOf(node.id).map((placement) => this.#deepestLevel(placement)));
  }

  #levelsOf({ part, children = [] }: DesignNode): number {
    if (part) return this.#levelsOf(this.design.nodes[part]!);
    return 1 + Math.max(0, ...children.map((id) => this.#levelsOf(this.design.nodes[id]!)));
  }

  #siblings(id: string): string[] {
    const parent = this.#parents.get(id);
    if (parent) return this.design.nodes[parent]!.children!;
    return this.#isPart(id) ? this.design.parts! : this.design.screens;
  }

  #place(node: DesignNode): DesignPlace {
    const parent = this.#parents.get(node.id);
    return placeOf(this.#drawnType(node), parent ? this.design.nodes[parent]!.type : this.#isPart(node.id) ? "frame" : null);
  }

  #outermostText(text: DesignNode): DesignNode {
    const parent = this.design.nodes[this.#parents.get(text.id) ?? ""];
    return parent?.type === "text" ? this.#outermostText(parent) : text;
  }

  #wordsAround(node: DesignNode | null): TextSoFar {
    return { chars: node?.type === "text" ? charsIn(this.design, this.#outermostText(node)) : 0 };
  }

  #label(node: DesignNode): string {
    return createDifferences(this.design, this.#known, NO_PROBLEMS).labelOf(node);
  }

  #node(id: unknown): DesignNode {
    if (typeof id === "string" && Object.hasOwn(this.design.nodes, id)) return this.design.nodes[id]!;
    const [placement, ...inside] = this.#placementAndIdsInside(id);
    if (placement) throw new NotAllowed(`${id} is inside ${this.#label(this.design.nodes[placement]!)}, a placement. Insert, Move and Delete work on the Shared part, where it is ${inside.at(-1)}. Update changes how it looks in this placement, and display: "none" leaves it out here.`);
    const named = Object.values(this.design.nodes).find((node) => node.name === id);
    throw new NotAllowed(`there is no node with the id ${short(id)}.${named ? ` The ${named.type} with that name has the id ${JSON.stringify(named.id)}.` : " Get() returns the Screens with every node's id."}`);
  }

  #parent(id: unknown): DesignNode | null {
    if (id === CANVAS) return null;
    const parent = this.#node(id);
    if (!parent.children) throw new NotAllowed(`${this.#label(parent)} can't hold other nodes. The parent is a frame's id, a text made of texts, "canvas" for a Screen, or "parts" for a Shared part.`);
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

  #readPlacement(input: Record<string, unknown>, { level, parent, insidePart, where }: Spot, nodes: DesignNode[], problems: Problems): string | null {
    const { type: _type, id: _id, part: wanted, children, ...rest } = input;
    const parts = partsIn(this.design), part = parts.find(({ id, name }) => id === wanted || name === wanted);
    const refuse = (what: string) => {
      problems.found.push(what);
      return null;
    };
    if (!part) {
      const names = parts.map(({ name }) => name!);
      const which = names.length ? meant(String(wanted), names) || ` There is ${list(names.map(short), "and")}.` : ` The Design has none yet: Insert("parts", { type: "frame", name: "Button", ... }) makes one.`;
      return refuse(wanted === undefined ? `${where} has no part. It takes the name of a Shared part.${which}` : `${where} has part: ${short(wanted)}, and there is no Shared part with that name.${which}`);
    }
    const label = `part ${short(input.name ?? part.name)}${where === "the node" ? "" : ` (${where})`}`, drawnType = this.#drawnType(part);
    if (!parent) return refuse(`${label} can't lie on the Canvas. Put it in a frame there, a Screen.`);
    if (parent === "text" && drawnType !== "text") return refuse(`${label} ${NOT_IN_A_TEXT}`);
    if (insidePart && (part.id === insidePart || usesIn(this.design)(part.id).has(insidePart))) return refuse(`${label} ${this.#insideItself(insidePart)}`);
    if (level - 1 + this.#levelsOf(part) > MAX_LEVELS) return refuse(`${label} ${TOO_DEEP}`);
    if (!isNothing(children)) refuse(`${label} has children. A placement shows what its part has; what looks different goes in changes.`);
    const id = this.#newId();
    nodes.push(this.#placement({ id, type: "part", part: part.id }, rest, { place: placeOf(drawnType, parent), label }, problems));
    return id;
  }

  #placement(node: DesignNode & { part: string }, given: Record<string, unknown>, spot: { place: DesignPlace; label: string }, problems: Problems): DesignNode {
    const { id, type, part, ...own } = node;
    return { id, type, part, ...createDifferences(this.design, this.#known, problems).of(this.design.nodes[part]!, own, given, spot) };
  }

  #newId(): string {
    return `${this.#idPrefix}${++this.#made}`;
  }

  #read(input: unknown, { level, parent, insidePart, words, where = "the node" }: Spot, nodes: DesignNode[], problems: Problems): string | null {
    if (!isRecord(input)) {
      problems.found.push(`${where} is ${short(input)}, not a node such as { type: "text", text: "Hello" }.`);
      return null;
    }
    const { type, id: given, children, ...rest } = input;
    if (!isNodeType(type)) {
      const isPartName = partsIn(this.design).some(({ name }) => name === type);
      problems.found.push(`${where} has ${type === undefined ? "no type" : `type: ${short(type)}`}. It takes ${isPartName ? `type: "part" and part: ${short(type)} for that Shared part` : TYPES_OF_NODES}.`);
      return null;
    }
    if (type === "part") return this.#readPlacement(input, { level, parent, insidePart, words, where }, nodes, problems);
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

    const id = this.#newId();
    const node: Record<string, unknown> = { id, type };
    nodes.push(node as unknown as DesignNode);
    const madeUpId = typeof given === "string" && !MADE_BY_SERVER.test(given);
    const values = Object.entries({ ...(madeUpId ? { id: given } : {}), ...rest }).filter(([, value]) => value !== null);
    setValues(node, values, { place, label, words }, this.#known, problems);
    if (parts) node.children = (Array.isArray(parts) ? parts : []).map((child, index) =>
      this.#read(child, { level: level + 1, parent: type, insidePart, words: type === "text" ? words : { chars: 0 }, where: `children[${index}] of ${name}` }, nodes, problems));
    return id;
  }
}
