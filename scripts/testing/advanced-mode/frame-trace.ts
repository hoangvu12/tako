// A frame-by-frame trace of the chat while a turn plays: every animation frame, where each row of the transcript sits
// (in the scroller's content, so scrolling is not movement), how opaque it is, which DOM node draws it, and how far the
// view is from the bottom. analyzeTrace names what a person sees as flicker: a row drawn by a new node (a remount), a
// row that dims and comes back (a flash), one that jumps and returns (jitter), a height that pops, and a chat that
// lets go of the bottom while it follows.

export interface TraceRow { key: string; node: number; top: number; height: number; opacity: number }
export interface TraceFrame { t: number; rows: TraceRow[]; fromBottom: number; following: boolean; scroll: number; view: number }
export interface TraceIssue { kind: "remount" | "flash" | "jitter" | "pop" | "unpinned" | "jump"; key: string; at: number; detail: string }

/** Evaluated in the page: starts recording into window.__advTrace; window.__advTraceStop() returns the frames. */
export const RECORDER = `(() => {
  const ids = new WeakMap(); let next = 0; const frames = []; let on = true;
  const idOf = (el) => { let id = ids.get(el); if (!id) { id = ++next; ids.set(el, id); } return id; };
  const keyOf = (el) => el.dataset.turnId ? "turn:" + el.dataset.turnId : el.dataset.callId ? "call:" + el.dataset.callId : el.dataset.mid ? "row:" + el.dataset.mid : null;
  const drawn = (el) => getComputedStyle(el).display === "contents" ? el.firstElementChild : el;
  const shown = (el) => !el.closest('.adv-collapse:not([data-open])') && !el.closest('[inert]');
  const tick = (t) => {
    if (!on) return;
    const scroller = document.querySelector('.glass-scroller');
    if (scroller) {
      const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
      const rows = [];
      for (const el of scroller.querySelectorAll('[data-turn-id], [data-call-id], [data-simple-rows] > [data-mid], [data-simple-rows] > * > [data-mid]')) {
        const key = keyOf(el); const box = drawn(el);
        if (!key || !box || !shown(box)) continue;
        const r = box.getBoundingClientRect();
        if (!r.height) continue;
        let opacity = 1; for (let n = box; n && n !== scroller; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
        rows.push({ key, node: idOf(box), top: Math.round((r.top - base) * 10) / 10, height: Math.round(r.height * 10) / 10, opacity: Math.round(opacity * 100) / 100 });
      }
      const fromBottom = Math.round(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight);
      frames.push({ t: Math.round(t), rows, fromBottom, following: !document.querySelector('[aria-label="Jump to latest messages"]'), scroll: Math.round(scroller.scrollTop), view: scroller.clientHeight });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__advTraceStop = () => { on = false; return frames; };
  return true;
})()`;

export function analyzeTrace(frames: readonly TraceFrame[]): TraceIssue[] {
  const issues: TraceIssue[] = [];
  const nodes = new Map<string, number>();
  const last = new Map<string, TraceRow>();
  const history = new Map<string, Array<{ top: number; onScreen: number }>>();
  for (const frame of frames) {
    for (const row of frame.rows) {
      const seen = nodes.get(row.key);
      if (seen !== undefined && seen !== row.node) issues.push({ kind: "remount", key: row.key, at: frame.t, detail: `node ${seen} replaced by ${row.node}` });
      nodes.set(row.key, row.node);
      const before = last.get(row.key);
      if (before) {
        if (before.opacity >= 0.99 && row.opacity < 0.7) issues.push({ kind: "flash", key: row.key, at: frame.t, detail: `opacity ${before.opacity} to ${row.opacity}` });
        if (Math.abs(row.height - before.height) > 48 && !row.key.startsWith("turn:")) issues.push({ kind: "pop", key: row.key, at: frame.t, detail: `height ${before.height} to ${row.height} in one frame` });
      }
      last.set(row.key, row);
      const trail = history.get(row.key) ?? [];
      trail.push({ top: row.top, onScreen: row.top - frame.scroll });
      if (trail.length > 10) trail.shift();
      history.set(row.key, trail);
      // jitter: moved more than 2px and back within the last 10 frames, with nothing settled between
      const start = trail[0]!;
      const away = trail.some((one) => Math.abs(one.top - start.top) > 2);
      if (trail.length === 10 && away && Math.abs(row.top - start.top) <= 0.5 && Math.abs(row.top - frame.scroll - start.onScreen) <= 0.5 && Math.abs(trail.at(-2)!.top - row.top) > 0.5) {
        issues.push({ kind: "jitter", key: row.key, at: frame.t, detail: `top ${start.top} moved and came back` });
        trail.splice(0);
      }
    }
  }
  return dedupe([...issues, ...foldJumps(frames)]);
}

const FRAME_MS = 1000 / 60;

/** A turn folding out of sight (its height dropping at once) must not move what is on screen: every row in view
 * keeps moving the way it moved the frame before or moves the frame after (the chat may be following new rows down, and
 * may have just begun to), within 6px a frame: a following scroll eases toward its target and may take a few px off one
 * frame, and a busy machine leaves frames out, so a move is counted per frame of its time. */
function foldJumps(frames: readonly TraceFrame[]): TraceIssue[] {
  const issues: TraceIssue[] = [];
  const screen = (frame: TraceFrame, key: string) => {
    const row = frame.rows.find((one) => one.key === key);
    return row && row.top - frame.scroll + row.height > 0 && row.top - frame.scroll < frame.view ? row.top - frame.scroll : undefined;
  };
  const perFrame = (px: number, from: TraceFrame, to: TraceFrame) => px / Math.max(1, Math.round((to.t - from.t) / FRAME_MS));
  for (let i = 2; i < frames.length; i++) {
    const [earlier, before, after, later] = [frames[i - 2]!, frames[i - 1]!, frames[i]!, frames[i + 1] ?? frames[i]!];
    const was = new Map(before.rows.map((row) => [row.key, row]));
    const folded = after.rows.some((row) => row.key.startsWith("turn:") && (was.get(row.key)?.height ?? 0) - row.height > 40);
    if (!folded) continue;
    for (const row of after.rows) {
      if (row.key.startsWith("turn:")) continue;
      const [a, b, c, d] = [screen(earlier, row.key), screen(before, row.key), screen(after, row.key), screen(later, row.key)];
      if (a === undefined || b === undefined || c === undefined) continue;
      const moved = perFrame(c - b, before, after);
      const isLikeTheNextFrame = d !== undefined && Math.abs(moved - perFrame(d - c, after, later)) <= 6;
      if (Math.abs(moved - perFrame(b - a, earlier, before)) > 6 && !isLikeTheNextFrame) issues.push({ kind: "jump", key: row.key, at: after.t, detail: `moved ${Math.round(c - b)}px on screen when a turn folded, after ${Math.round(b - a)}px the frame before` });
    }
  }
  return issues;
}

export function unpinned(frames: readonly TraceFrame[]): TraceIssue[] {
  const maxGapPx = 6, maxStuckFrames = 8;
  const issues: TraceIssue[] = [];
  let streak = 0;
  let before = Infinity;
  for (const frame of frames) {
    const isApproaching = frame.fromBottom < before;
    before = frame.fromBottom;
    streak = frame.following && frame.fromBottom > maxGapPx && !isApproaching ? streak + 1 : 0;
    if (streak === maxStuckFrames) issues.push({ kind: "unpinned", key: "scroller", at: frame.t, detail: `${frame.fromBottom}px above the bottom for ${maxStuckFrames} frames` });
  }
  return issues;
}

function dedupe(issues: TraceIssue[]): TraceIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => { const id = `${issue.kind}:${issue.key}`; if (seen.has(id)) return false; seen.add(id); return true; });
}
