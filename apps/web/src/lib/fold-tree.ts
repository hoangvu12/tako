export interface FoldNode<N> {
  id: string;
  /** Itself or anything under it is still going. */
  running: boolean;
  children: readonly N[];
}

export interface Fold {
  /** Branches the person opened or folded by hand. */
  branches: ReadonlyMap<string, boolean>;
  /** How many finished rows each level shows; absent while they are hidden. */
  shown: ReadonlyMap<string, number>;
  /** Ended rows that keep their place for now. */
  held: ReadonlySet<string>;
}

export const FOLD_PAGE = 5;

interface Placed {
  key: string;
  depth: number;
  /** The levels above whose line passes this row on its way to a later sibling. */
  through: number[];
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
  /** How many more the next press shows. */
  more: number;
  canHide: boolean;
}

export type FoldRow<N> = NodeRow<N> | FoldButtonRow;

/** The rows a folding tree shows. Each level lists what is going, oldest first, then its finished ones, newest first,
 * once they are asked for. Under a finished row they need no asking: its arrow shows them. */
export function foldRows<N extends FoldNode<N>>(roots: readonly N[], level: string, fold: Fold, depth = 0): FoldRow<N>[] {
  const going = (node: N) => node.running || fold.held.has(node.id);

  const rowsOf = (nodes: readonly N[], levelId: string, at: number, through: number[], underFinished: boolean): FoldRow<N>[] => {
    const finished = nodes.filter((node) => !going(node)).reverse();
    const asked = fold.shown.get(levelId) ?? 0;
    const shown = Math.min(finished.length, underFinished ? Math.max(asked, FOLD_PAGE) : asked);
    const listed = [...nodes.filter(going), ...finished.slice(0, shown)];
    const rows = listed.flatMap((node, index): FoldRow<N>[] => {
      const lastOfLevel = index === listed.length - 1;
      const open = node.children.length > 0 && (fold.branches.get(node.id) ?? going(node));
      const row: NodeRow<N> = {
        kind: "node", key: node.id, node, depth: at, through, lastOfLevel,
        ...(node.children.length ? { branch: { count: node.children.length, open } } : {}),
      };
      return open ? [row, ...rowsOf(node.children, node.id, at + 1, lastOfLevel ? through : [...through, at], !going(node))] : [row];
    });
    const hidden = finished.length - shown;
    if (!finished.length || (underFinished && !hidden)) return rows;
    return [...rows, { kind: "fold", key: `fold:${levelId}`, level: levelId, depth: at, through, finished: finished.length, shown, more: Math.min(hidden, FOLD_PAGE), canHide: !underFinished }];
  };

  return rowsOf(roots, level, depth, [], false);
}

export function runningIds<N extends FoldNode<N>>(nodes: readonly N[]): string[] {
  return nodes.flatMap((node) => [...(node.running ? [node.id] : []), ...runningIds(node.children)]);
}
