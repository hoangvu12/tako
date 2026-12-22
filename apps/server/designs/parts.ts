import type { Design, DesignDifference, DesignDifferences, DesignNode, DesignNodeType, DrawnNodeType } from "../../../packages/shared/design/design.ts";
import { nodesOfPlacement } from "../../../packages/shared/design/plain.ts";
import { variablesIn } from "../../../packages/shared/design/variables.ts";

export type NestedNode = Omit<DesignNode, "children" | "changes" | "fonts" | "outline"> & { children?: Array<NestedNode | string>; changes?: Record<string, unknown> };

export const partsIn = (design: Design): DesignNode[] => (design.parts ?? []).map((id) => design.nodes[id]!);

export const isPlacement = (node: DesignNode): node is DesignNode & { part: string } => node.type === "part";

/** The node of a Shared part that a placement draws outermost: a part can itself be a placement of another one. */
export const drawnFor = (design: Design, node: DesignNode): DesignNode & { type: DrawnNodeType } =>
  (isPlacement(node) ? drawnFor(design, design.nodes[node.part]!) : node as DesignNode & { type: DrawnNodeType });

export interface InsideNode { node: DesignNode; parentType: DesignNodeType }

/** What a placement of `part` can change by name or id: everything in the part under its outermost node. */
export function insideOf(design: Design, part: DesignNode): InsideNode[] {
  const under = ({ type, children = [] }: DesignNode): InsideNode[] => children.flatMap((id) => {
    const node = design.nodes[id]!;
    return [{ node, parentType: type }, ...under(node)];
  });
  return under(drawnFor(design, part));
}

export const isNameOfOne = (inside: readonly InsideNode[], name: string | undefined): boolean => inside.filter(({ node }) => node.name === name).length === 1;

/** Every value of a node and of what it says about the inside of its part. */
export const valuesOf = ({ changes = {}, ...values }: DesignDifference): Array<[name: string, value: unknown]> =>
  [...Object.entries(values), ...Object.values(changes).flatMap(valuesOf)];

/** Which Shared parts and named values are in what a node shows, also through other parts and other named values. */
export function usesIn(design: Design): (id: string) => ReadonlySet<string> {
  const known = new Map<string, Set<string>>();
  const withInner = (variable: string): string[] => [variable, ...variablesIn(design.variables?.[variable]).flatMap(withInner)];
  return function uses(id): ReadonlySet<string> {
    const listed = known.get(id);
    if (listed) return listed;
    const node = design.nodes[id]!;
    const found = new Set([
      ...valuesOf(node).flatMap(([, value]) => variablesIn(value)).flatMap(withInner),
      ...(isPlacement(node) ? [node.part, ...uses(node.part)] : []),
      ...(node.children ?? []).flatMap((child) => [...uses(child)]),
    ]);
    known.set(id, found);
    return found;
  };
}

export function withoutDifferencesFor(gone: ReadonlySet<string>, changes: DesignDifferences): DesignDifferences {
  return Object.fromEntries(Object.entries(changes).filter(([id]) => !gone.has(id)).map(([id, { changes: inner, ...values }]) =>
    [id, { ...values, ...(inner && { changes: withoutDifferencesFor(gone, inner) }) }]));
}

/** How many nodes there are to draw and to look through, with a Shared part counted each time it is placed. */
export function writtenOutNodeCount(design: Design): number {
  const known = new Map<string, number>();
  const count = (id: string): number => {
    const { part, children = [] } = design.nodes[id]!;
    const nodes = known.get(id) ?? (part ? count(part) : children.reduce((sum, child) => sum + count(child), 1));
    known.set(id, nodes);
    return nodes;
  };
  return [...design.screens, ...design.parts ?? []].reduce((sum, id) => sum + count(id), 0);
}

/** The Design with the node `id` among its nodes, also when it is one inside a placement, such as `b3-a6`. */
export function withNode(design: Design, id: string): Design | null {
  if (Object.hasOwn(design.nodes, id)) return design;
  const outer = id.split("-")[0]!, placement = Object.hasOwn(design.nodes, outer) ? design.nodes[outer]! : null;
  if (!placement || !isPlacement(placement)) return null;
  const nodes = { ...design.nodes, ...Object.fromEntries(nodesOfPlacement(design.nodes, placement).map((node) => [node.id, node])) };
  return Object.hasOwn(nodes, id) ? { ...design, nodes } : null;
}

function differencesByName(design: Design, part: DesignNode, changes: DesignDifferences): Record<string, unknown> {
  const inside = insideOf(design, part);
  return Object.fromEntries(Object.entries(changes).flatMap(([id, { fonts: _fonts, outline: _outline, changes: inner, ...values }]) => {
    const { node } = inside.find((one) => one.node.id === id)!;
    const shown = { ...values, ...(inner && isPlacement(node) && nonEmpty("changes", differencesByName(design, node, inner))) };
    return Object.keys(shown).length ? [[isNameOfOne(inside, node.name) ? node.name! : id, shown]] : [];
  }));
}

const nonEmpty = (name: string, record: Record<string, unknown>) => (Object.keys(record).length ? { [name]: record } : {});

export function nested(design: Design, id: string, depth: number): NestedNode {
  const { children, fonts: _fonts, outline: _outline, part, changes, ...node } = design.nodes[id]!;
  if (part) return { ...node, part: design.nodes[part]!.name, ...(changes && nonEmpty("changes", differencesByName(design, design.nodes[id]!, changes))) } as NestedNode;
  if (!children) return node as NestedNode;
  return { ...node, children: depth > 0 ? children.map((child) => nested(design, child, depth - 1)) : children } as NestedNode;
}
