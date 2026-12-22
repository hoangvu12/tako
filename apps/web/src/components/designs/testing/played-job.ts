import { stepsOf, type DesignJob } from "../../../../../../scripts/testing/design-jobs";
import { playIn, type Play } from "../playback";
import type { DesignBox } from "../renderer";

const TICK_MS = 120;
const TURN_ENDS_AFTER_MS = 500;
const WATCHED_AFTER_END_MS = 8000;

export interface JobMoment {
  now: number;
  play: Play;
  boxes: ReadonlyMap<string, DesignBox>;
  isChecking: boolean;
  isOver: boolean;
}

export function* momentsOf(job: DesignJob, every = TICK_MS): Generator<JobMoment> {
  const steps = stepsOf(job), endsAt = steps.at(-1)!.at + TURN_ENDS_AFTER_MS;
  const touched = new Set<string>();
  let play: Play = { design: job.design, parts: [], since: 0 };
  for (let now = 0, next = 0; now < endsAt + WATCHED_AFTER_END_MS; now += every) {
    for (; next < steps.length && steps[next]!.at <= now; next += 1) {
      const { block, by } = steps[next]!;
      if (!block) continue;
      block.touched.forEach((screen) => touched.add(screen));
      play = playIn(play, block.design, [{ worker: by, nodes: Object.keys(block.change.nodes) }], now, false);
    }
    const { screens, nodes } = play.design;
    const boxes = new Map(screens.filter((id) => touched.has(id)).map((id) => {
      const { left, top, width, height } = nodes[id] as { left?: number; top?: number; width?: number; height?: number };
      return [id, { x: left ?? 0, y: top ?? 0, w: width!, h: height! }];
    }));
    yield { now, play, boxes, isChecking: steps.some(({ at, looksFor }) => looksFor !== undefined && now >= at && now < at + looksFor), isOver: now >= endsAt };
  }
}
