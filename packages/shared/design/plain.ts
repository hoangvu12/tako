import type { Design, DesignDifference, DesignDifferences, DesignNode, DesignVariables } from "./design.ts";
import { isProperty } from "./properties.ts";
import { cssValue, meansUnset } from "./values.ts";
import { usesVariables, withVariables } from "./variables.ts";

type Nodes = Design["nodes"];

function together(under: DesignDifferences = {}, over: DesignDifferences = {}): DesignDifferences {
  return { ...under, ...Object.fromEntries(Object.entries(over).map(([id, difference]) => [id, withDifference(under[id] ?? {}, difference)])) };
}

export function withDifference<Changed extends DesignDifference>(node: Changed, { changes, ...values }: DesignDifference = {}): Changed {
  return { ...node, ...values, ...(changes && { changes: together(node.changes, changes) }) };
}

export function outermostOf(nodes: Nodes, node: DesignNode): DesignNode {
  if (node.type !== "part") return node;
  const { type: _type, part, ...own } = node;
  return withDifference(outermostOf(nodes, nodes[part!]!), own);
}

export function nodesOfPlacement(nodes: Nodes, placement: DesignNode): DesignNode[] {
  const { changes = {}, ...outermost } = outermostOf(nodes, placement);
  const idHere = (id: string) => `${placement.id}-${id}`;

  function drawnBy(node: DesignNode): DesignNode[] {
    if (!node.children) return [node];
    const children = node.children.filter((id) => changes[id]?.display !== "none");
    return [{ ...node, children: children.map(idHere) }, ...children.flatMap((id) => {
      const child = { ...withDifference(nodes[id]!, changes[id]), id: idHere(id) };
      return child.type === "part" ? nodesOfPlacement(nodes, child) : drawnBy(child);
    })];
  }

  return drawnBy(outermost);
}

function withPlainValues(node: DesignNode, variables: DesignVariables): DesignNode {
  const values = Object.entries(node);
  if (!values.some(([name, value]) => usesVariables(value) || (isProperty(name) && meansUnset(name, value)))) return node;
  return Object.fromEntries(values.flatMap(([name, value]) => {
    if (!isProperty(name)) return [[name, value]];
    const plain = usesVariables(value) ? cssValue(name, withVariables(value, variables)) : meansUnset(name, value) ? undefined : value;
    return plain === undefined || plain === null ? [] : [[name, plain]];
  })) as unknown as DesignNode;
}

const made = new WeakMap<DesignNode, { from: readonly unknown[]; nodes: readonly DesignNode[] }>();

function madeOnce(node: DesignNode, from: readonly unknown[], make: () => readonly DesignNode[]): readonly DesignNode[] {
  const known = made.get(node);
  if (known?.from.length === from.length && known.from.every((one, i) => one === from[i])) return known.nodes;
  const nodes = make();
  made.set(node, { from, nodes });
  return nodes;
}

const NO_VARIABLES: DesignVariables = {};
const plainDesigns = new WeakMap<Design, Design>();

export function plainDesign(design: Design): Design {
  const { parts, variables = NO_VARIABLES, ...rest } = design;
  if (!parts && variables === NO_VARIABLES) return design;
  const known = plainDesigns.get(design);
  if (known) return known;

  const nodesOfPart = new Map<string, DesignNode[]>();
  function allIn(part: string): DesignNode[] {
    const listed = nodesOfPart.get(part);
    if (listed) return listed;
    const withAllInside = (node: DesignNode): DesignNode[] =>
      [node, ...(node.part ? allIn(node.part) : []), ...(node.children ?? []).flatMap((id) => withAllInside(design.nodes[id]!))];
    const all = withAllInside(design.nodes[part]!);
    nodesOfPart.set(part, all);
    return all;
  }

  const inParts = new Set((parts ?? []).flatMap(allIn));
  const nodes: Nodes = {};
  for (const node of Object.values(design.nodes)) {
    if (inParts.has(node)) continue;
    const drawn = madeOnce(node, [variables, ...(node.part ? allIn(node.part) : [])], () =>
      (node.part ? nodesOfPlacement(design.nodes, node) : [node]).map((one) => withPlainValues(one, variables)));
    for (const one of drawn) nodes[one.id] = one;
  }
  const plain = { ...rest, nodes };
  plainDesigns.set(design, plain);
  return plain;
}

export const plainDesignWithParts = (design: Design): Design => plainDesign({ ...design, parts: [] });
