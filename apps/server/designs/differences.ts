import type { Design, DesignDifference, DesignDifferences, DesignNode } from "../../../packages/shared/design/design.ts";
import { outermostOf, withDifference } from "../../../packages/shared/design/plain.ts";
import { isProperty, type DesignPlace } from "../../../packages/shared/design/properties.ts";
import { meansUnset, type Stored } from "../../../packages/shared/design/values.ts";
import { list, placeOf, type Known } from "./check.ts";
import { called, isNothing, isRecord, setValues, short, type Problems } from "./node-values.ts";
import { drawnFor, insideOf, isPlacement, type InsideNode } from "./parts.ts";
import { SHORTHANDS } from "./shorthands.ts";
import { storedWith } from "./values.ts";

const LISTED = 12;
const WITHOUT: Partial<Record<string, Stored>> = { flexGrow: 0, flexShrink: 1, flexBasis: "auto", lineHeight: "normal" };

interface Spot { place: DesignPlace; label: string; isInside: boolean }

/** Checks and joins what placements say about their Shared parts. `null` takes a difference back. */
export function createDifferences(design: Design, known: Known, problems: Problems) {
  const labelOf = (node: DesignNode) => `${called(node.type, node.name ?? (isPlacement(node) ? design.nodes[node.part]!.name : undefined), node.text)} (${node.id})`;

  function takenBack(key: string, node: DesignNode): string[] {
    if (key === "icon") return ["icon", "outline"];
    return Object.keys(SHORTHANDS.get(key)?.changes(null, node, storedWith(known.variables)) ?? { [key]: null });
  }

  function onNode(node: DesignNode, own: DesignDifference, given: Record<string, unknown>, { place, label, isInside }: Spot): DesignDifference {
    const next: Record<string, unknown> = { ...own };
    const isHidden = isInside && given.display === "none";
    for (const key of Object.keys(given)) if (given[key] === null) for (const name of takenBack(key, node)) delete next[name];
    const seen = Object.fromEntries(Object.entries({ ...node, ...next }).filter(([name, value]) => !(isProperty(name) && meansUnset(name, value))));
    const values = Object.entries(given).filter(([key, value]) => value !== null && !(isHidden && key === "display"));
    const changed = setValues(seen, values, { place, label, words: { chars: 0 } }, known, problems);
    for (const [name, value] of Object.entries(changed)) next[name] = value ?? WITHOUT[name] ?? "none";
    return isHidden ? { ...next, display: "none" } : next;
  }

  function find(part: DesignNode, inside: readonly InsideNode[], wanted: string): InsideNode | string {
    const byId = inside.find(({ node }) => node.id === wanted), named = inside.filter(({ node }) => node.name === wanted);
    if (byId || named.length === 1) return byId ?? named[0]!;
    const name = JSON.stringify(part.name);
    if (named.length) return `changes ${short(wanted)}, and ${named.length} nodes in ${name} have that name: ${list(named.map(({ node }) => node.id), "and")}. Go by the id.`;
    const labels = inside.map(({ node }) => labelOf(node)), more = labels.length - LISTED;
    return `changes ${short(wanted)}, and nothing in ${name} has that name or id. ${labels.length ? `It has ${list(more > 0 ? [...labels.slice(0, LISTED), `${more} more`] : labels, "and")}.` : "Nothing is in it: what looks different goes on the placement itself."}`;
  }

  function onInside(part: DesignNode, under: DesignDifferences, own: DesignDifferences, given: unknown, label: string): DesignDifferences {
    const problem = (what: string) => problems.found.push(`${label} ${what}`);
    const next = { ...own };
    if (!isRecord(given)) {
      problem(`has changes: ${short(given)}. It takes an object with a name or id from the part and what looks different there, such as { Label: { text: "Save" } }.`);
      return next;
    }
    const inside = insideOf(design, part);
    for (const [wanted, values] of Object.entries(given)) {
      const found = find(part, inside, wanted);
      if (typeof found === "string") problem(found);
      else if (values === null) delete next[found.node.id];
      else if (!isRecord(values)) problem(`has ${short(values)} for ${short(wanted)} in its changes. It takes an object, such as { text: "Save" }.`);
      else {
        const { node, parentType } = found;
        const spot = { place: placeOf(drawnFor(design, node).type, parentType), label: `${labelOf(node)} in ${label}`, isInside: true };
        next[node.id] = onEither(withDifference(node, under[node.id]), next[node.id] ?? {}, values, spot);
        if (!Object.keys(next[node.id]!).length) delete next[node.id];
      }
    }
    return next;
  }

  /** `shown` is what the placement draws outermost without its own differences. */
  function onPlacement(part: DesignNode, shown: DesignNode, { changes: ownInside = {}, ...own }: DesignDifference, { changes: given, ...values }: Record<string, unknown>, spot: Spot): DesignDifference {
    const { changes: under = {}, ...node } = shown;
    if (!isNothing(values.text) && node.type !== "text") {
      const text = insideOf(design, part).find((one) => one.node.type === "text")?.node;
      problems.found.push(`${spot.label} has a text of its own, and ${JSON.stringify(part.name)} is ${node.type === "icon" || node.type === "image" ? "an" : "a"} ${node.type}.${text ? ` Change the text inside by its name or id: changes: { ${JSON.stringify(text.name ?? text.id)}: { text: ${short(values.text)} } }.` : ""}`);
      return own;
    }
    const next = onNode(node, own, values, spot);
    const inside = given === undefined ? ownInside : given === null ? {} : onInside(part, under, ownInside, given, spot.label);
    return Object.keys(inside).length ? { ...next, changes: inside } : next;
  }

  const onEither = (node: DesignNode, own: DesignDifference, given: Record<string, unknown>, spot: Spot): DesignDifference =>
    (isPlacement(node) ? onPlacement(design.nodes[node.part]!, outermostOf(design.nodes, node), own, given, spot) : onNode(node, own, given, spot));

  return {
    labelOf,
    of(part: DesignNode, own: DesignDifference, given: Record<string, unknown>, spot: Omit<Spot, "isInside">): DesignDifference {
      return onPlacement(part, outermostOf(design.nodes, part), own, given, { ...spot, isInside: false });
    },
  };
}
