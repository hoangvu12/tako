export interface FoldNode<N> {
  id: string;
  runningInBranch: boolean;
  children: readonly N[];
}

export interface Fold {
  openedByHand: ReadonlyMap<string, boolean>;
  finishedShownByLevel: ReadonlyMap<string, number>;
  endedInPlace: ReadonlySet<string>;
}

export const FOLD_PAGE = 5;

interface Placed {
  key: string;
  depth: number;
  continuingLevels: number[];
}

export interface NodeRow<N> extends Placed {
  kind: "node";
  node: N;
  lastOfLevel: boolean;
  branch?: { count: number; open: boolean };
}

export interface FoldButtonRow extends Placed {
  kind: "fold";
  level: string;
  finished: number;
  shown: number;
  nextPageSize: number;
  canHide: boolean;
}

export type FoldRow<N> = NodeRow<N> | FoldButtonRow;

export function foldRows<N extends FoldNode<N>>(roots: readonly N[], level: string, fold: Fold, depth = 0): FoldRow<N>[] {
  const going = (node: N) => node.runningInBranch || fold.endedInPlace.has(node.id);
  const newestFinishedFirst = (nodes: readonly N[]) => nodes.filter((node) => !going(node)).reverse();
  const finishedShown = (levelId: string, finished: number, underFinished: boolean) => {
    const asked = fold.finishedShownByLevel.get(levelId) ?? 0;
    return Math.min(finished, underFinished ? Math.max(asked, FOLD_PAGE) : asked);
  };

  const rowsOf = (nodes: readonly N[], levelId: string, at: number, continuingLevels: number[], underFinished: boolean): FoldRow<N>[] => {
    const finished = newestFinishedFirst(nodes);
    const shown = finishedShown(levelId, finished.length, underFinished);
    const listed = [...nodes.filter(going), ...finished.slice(0, shown)];
    const rows = listed.flatMap((node, index): FoldRow<N>[] => {
      const lastOfLevel = index === listed.length - 1;
      const open = node.children.length > 0 && (fold.openedByHand.get(node.id) ?? going(node));
      const row: NodeRow<N> = {
        kind: "node", key: node.id, node, depth: at, continuingLevels, lastOfLevel,
        ...(node.children.length ? { branch: { count: node.children.length, open } } : {}),
      };
      return open ? [row, ...rowsOf(node.children, node.id, at + 1, lastOfLevel ? continuingLevels : [...continuingLevels, at], !going(node))] : [row];
    });
    const hidden = finished.length - shown;
    if (!finished.length || (underFinished && !hidden)) return rows;
    return [...rows, { kind: "fold", key: `fold:${levelId}`, level: levelId, depth: at, continuingLevels, finished: finished.length, shown, nextPageSize: Math.min(hidden, FOLD_PAGE), canHide: !underFinished }];
  };

  return rowsOf(roots, level, depth, [], false);
}

export function runningIds<N extends FoldNode<N>>(nodes: readonly N[]): string[] {
  return nodes.flatMap((node) => [...(node.runningInBranch ? [node.id] : []), ...runningIds(node.children)]);
}

export function pathTo<N extends FoldNode<N>>(nodes: readonly N[], id: string | undefined): ReadonlySet<string> {
  for (const node of nodes) {
    if (node.id === id) return new Set([id]);
    const below = pathTo(node.children, id);
    if (below.size) return new Set([node.id, ...below]);
  }
  return new Set();
}
