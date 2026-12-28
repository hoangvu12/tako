import { plainDesign } from "../../../../../../../packages/shared/design/plain";
import { stepsOf, type DesignJob } from "../../../../../../../scripts/testing/design-jobs";
import { nodesToPlay, playIn, type Play } from "@/components/organisms/designs/playback";
import type { DesignBox } from "@/components/organisms/designs/renderer";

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
  let play: Play = { design: plainDesign(job.design), parts: [], since: 0 };
  for (let now = 0, next = 0; now < endsAt + WATCHED_AFTER_END_MS; now += every) {
    for (; next < steps.length && steps[next]!.at <= now; next += 1) {
      const { block, by } = steps[next]!;
      if (!block) continue;
      block.touched.forEach((screen) => touched.add(screen));
      const design = plainDesign(block.design);
      play = playIn(play, design, [{ worker: by, nodes: nodesToPlay(play.design, design, Object.keys(block.change.nodes)) }], now, false);
    }
    const { screens, nodes } = play.design;
    const boxes = new Map(screens.filter((id) => touched.has(id)).map((id) => {
      const { left, top, width, height } = nodes[id] as { left?: number; top?: number; width?: number; height?: number };
      return [id, { x: left ?? 0, y: top ?? 0, w: width!, h: height! }];
    }));
    yield { now, play, boxes, isChecking: steps.some(({ at, looksFor }) => looksFor !== undefined && now >= at && now < at + looksFor), isOver: now >= endsAt };
  }
}
