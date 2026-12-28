export type SlidePath = { duration: number; points: number[] };
export type SlideRun = { stop: () => number };
type Layer<El = HTMLElement | null> = { el: El; at: (position: number) => Keyframe };

const FRAMES_PER_SECOND = 60;

export function playLayers(path: SlidePath, lead: Layer<HTMLElement>, under: Layer[], { axis, rest, landed, stopped }: {
  axis: "x" | "y";
  rest: (position: number) => void;
  landed: () => void;
  stopped?: () => void;
}): SlideRun {
  const options: KeyframeAnimationOptions = { duration: path.duration, fill: "forwards", easing: "linear" };
  const runs = [lead, ...under].flatMap(({ el, at }) => (el ? [el.animate(path.points.map((position) => at(position)), options)] : []));
  const end = path.points.at(-1)!;
  let over = false;
  const hand = (position: number) => {
    over = true;
    for (const run of runs) {
      try { run.commitStyles(); } catch {}
      run.cancel();
    }
    rest(position);
  };
  runs[0]!.onfinish = () => { if (!over) { hand(end); landed(); } };
  return {
    stop: () => {
      if (over) return 0;
      const frame = Math.floor(Number(runs[0]!.currentTime ?? 0) / (1000 / FRAMES_PER_SECOND));
      const speed = ((path.points[frame + 1] ?? end) - (path.points[frame] ?? end)) * FRAMES_PER_SECOND;
      const drawn = new DOMMatrixReadOnly(getComputedStyle(lead.el).transform);
      hand(axis === "x" ? drawn.m41 : drawn.m42);
      stopped?.();
      return speed;
    },
  };
}
