import type { Design, DesignNode } from "../../../../../packages/shared/design/design";

export const PART_MS = 70;
export const FADE_MS = 240;
const CURSOR_LEADS_MS = 200;
const MOST_BEHIND_MS = 1500;
const REMEMBERED_MS = 4000;

export interface PlayedPart {
  id: string;
  screen: string;
  worker: string | null;
  isNew: boolean;
  at: number;
  showsAt: number;
  before?: DesignNode;
}

export interface Play {
  design: Design;
  parts: readonly PlayedPart[];
  since: number;
}

export interface Work {
  worker: string | null;
  nodes: readonly string[];
}

type Unplaced = Omit<PlayedPart, "at" | "worker">;

function sameLook(a: DesignNode, b: DesignNode): boolean {
  const { children: _a, ...was } = a, { children: _b, ...is } = b;
  const names = Object.keys(was) as (keyof typeof was)[];
  return names.length === Object.keys(is).length && names.every((name) => was[name] === is[name]);
}

const childrenOf = (node: DesignNode | null | undefined): readonly string[] => node?.children ?? [];

export function changedNodes(before: Design, after: Design): string[] {
  const changed: string[] = [];
  const visit = (id: string) => {
    const was = before.nodes[id], is = after.nodes[id]!;
    if (!was || !sameLook(was, is) || String(was.children) !== String(is.children)) changed.push(id);
    childrenOf(is).forEach(visit);
  };
  after.screens.forEach(visit);
  return changed;
}

/** What a block changed on the Screens, in the order it drew. A new placement of a Shared part comes as one, and a change in a part as one in each placement. */
export function nodesToPlay(before: Design, after: Design, drawn: readonly string[]): string[] {
  const isNew = (id: string) => Boolean(after.nodes[id] && !before.nodes[id]);
  const isInNewPlacement = (id: string) => id.split("-").slice(0, -1).some((_, end, path) => isNew(path.slice(0, end + 1).join("-")));
  return [...new Set([...drawn, ...changedNodes(before, after)])].filter((id) => !isInNewPlacement(id));
}

export function designWithout(design: Design, changes: ReadonlyArray<{ nodes: Readonly<Record<string, DesignNode | null>>; screens?: readonly string[] }>): Design {
  const drawn = new Set(changes.flatMap(({ nodes }) => Object.keys(nodes)));
  const added = [
    ...changes.flatMap(({ nodes }) => Object.values(nodes)).flatMap((node) => childrenOf(node)),
    ...changes.flatMap(({ screens = [] }) => screens),
  ].filter((id) => drawn.has(id));
  const nodes = { ...design.nodes };
  for (const id of added) delete nodes[id];
  return { ...design, nodes };
}

const parentsIn = ({ nodes }: Design): ReadonlyMap<string, string> =>
  new Map(Object.values(nodes).flatMap((node) => childrenOf(node).map((child) => [child, node.id] as const)));

export function playIn({ design: before, parts }: Pick<Play, "design" | "parts">, after: Design, work: readonly Work[], now: number, atOnce: boolean): Play {
  const { screens, nodes } = after;
  const parentsBefore = parentsIn(before), parents = parentsIn(after);
  const screenOf = (id: string): string => (screens.includes(id) ? id : screenOf(parents.get(id)!));
  const partOf = (id: string): string => {
    const parent = parents.get(id);
    return parent && nodes[parent]!.type === "text" ? partOf(parent) : id;
  };
  const isWaiting = (part: PlayedPart) => part.at > now;
  const known = parts.filter((part) => nodes[part.id]).map((part) => ({ ...part, screen: screenOf(part.id) }));
  const met = new Set(known.filter(isWaiting).map((part) => part.id));

  function partFor(changed: string): Unplaced[] {
    const id = partOf(changed), was = before.nodes[id], is = nodes[id];
    if (!is || met.has(id)) return [];
    const part = { id, screen: screenOf(id), isNew: !was, showsAt: 0 };
    if (!was) return [part];
    const looksOther = !sameLook(was, is);
    const onlyHoldsNew = id === changed && !looksOther && childrenOf(is).some((child) => !before.nodes[child]);
    if (onlyHoldsNew) return [];
    const canWait = parents.get(id) === parentsBefore.get(id) && (is.type !== "text" || (!was.children && !is.children));
    return [looksOther && canWait ? { ...part, before: was } : part];
  }

  function lane({ worker, nodes: worked }: Work): PlayedPart[] {
    const own = known.filter((part) => part.worker === worker);
    const waiting = own.filter(isWaiting);
    const last = Math.max(-Infinity, ...own.filter((part) => !isWaiting(part)).map((part) => part.at));
    const added = worked.flatMap((changed) => partFor(changed).map((part) => {
      met.add(part.id);
      return { ...part, worker, at: 0, showsAt: screens.includes(part.id) ? now : 0 };
    }));
    if (atOnce) return added.map((part) => ({ ...part, at: now - FADE_MS, showsAt: now - FADE_MS }));
    const line = [...waiting, ...added];
    const pace = Math.min(PART_MS, MOST_BEHIND_MS / line.length);
    const first = waiting.length ? Math.min(waiting[0]!.at, now + pace)
      : now - last < CURSOR_LEADS_MS ? Math.max(now, last + pace)
      : now + CURSOR_LEADS_MS;
    return line.map((part, place) => {
      const at = first + place * pace;
      return { ...part, at, showsAt: screens.includes(part.id) ? part.showsAt : at };
    });
  }

  const lanes = work.map(lane);
  const isTaken = (part: PlayedPart) => !atOnce && isWaiting(part) && work.some(({ worker }) => worker === part.worker);
  const lastOf = (worker: string | null) => known.findLast((part) => part.worker === worker && !isWaiting(part));
  const kept = known.filter((part) => !isTaken(part) && (isWaiting(part) || now - part.at < REMEMBERED_MS || part === lastOf(part.worker)));
  return { design: after, parts: [...kept, ...lanes.flat()].toSorted((a, b) => a.at - b.at), since: now };
}

export function shownAt({ design, parts }: Play, now: number): Design {
  const nodes: Record<string, DesignNode> = {};
  for (const { id, at, before } of parts) {
    if (before && now < at) nodes[id] = before.type === "text" ? before : { ...before, children: design.nodes[id]!.children };
  }
  for (const { id, isNew, showsAt } of parts) {
    const shown = (now - showsAt) / FADE_MS;
    if (!isNew || shown >= 1) continue;
    const node = nodes[id] ?? design.nodes[id]!;
    nodes[id] = { ...node, opacity: Number(node.opacity ?? 1) * Math.max(0, shown) };
  }
  return Object.keys(nodes).length ? { ...design, nodes: { ...design.nodes, ...nodes } } : design;
}

export const isPlaying = ({ parts }: Play, now: number): boolean => parts.some((part) => part.at + FADE_MS > now);

export function partUnderCursor({ parts }: Play, worker: string, now: number): PlayedPart | undefined {
  return parts.findLast((part) => part.worker === worker && part.at <= now + CURSOR_LEADS_MS);
}
