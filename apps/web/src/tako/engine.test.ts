// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { MarkState } from "../components/mascot-engine";
import { DuskMark } from "../components/mascot-view";
import { createAnimator } from "./animator";
import { createDirector } from "./director";
import { smallSlotGrowth } from "./draw";
import { stillTakoMarkup } from "./engine";
import { stateFace } from "./faces";
import { MOVE_NAMES, loadMove, type Move, type MoveName } from "./moves";
import type { Point } from "./puppet/key";
import { REST } from "./puppet/rest";
import { FLOOR, onBody } from "./puppet/style";
import { ANY_ROOM, fitFor, shiftInRoom, type Room } from "./room";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FRAME = 1 / 60;
const moves = {} as Record<MoveName, Move>;
beforeAll(async () => {
  for (const name of MOVE_NAMES) moves[name] = await loadMove(name);
});

/** The farthest any outline point travels from one 60 fps frame to the next. */
const largestStep = (outlines: readonly Point[][]) => {
  let largest = 0;
  for (let f = 1; f < outlines.length; f += 1) {
    outlines[f]!.forEach((p, i) => { largest = Math.max(largest, Math.hypot(p[0] - outlines[f - 1]![i]![0], p[1] - outlines[f - 1]![i]![1])); });
  }
  return largest;
};

/** A move's own largest step, played alone from start to end. */
const ownStep = (name: MoveName) => largestStep(Array.from({ length: Math.round(moves[name].seconds * 60) + 1 }, (_, f) => moves[name].keyAt(f * FRAME).outline));

function tako(first: MarkState) {
  const animator = createAnimator(), director = createDirector(animator, first), outlines: Point[][] = [];
  const run = (seconds: number) => {
    for (let left = Math.round(seconds / FRAME); left > 0; left -= 1) {
      director.advance(FRAME);
      animator.advance(FRAME);
      outlines.push(animator.frame().key.outline);
    }
  };
  return { animator, director, run, outlines, playing: () => animator.status().move };
}

describe("tako bodies", () => {
  const drawn = (body?: string | null) => stillTakoMarkup("idle", { ink: "#604878", body }, "test");

  it("stands a bot with no saved body, or one no version draws, on the regular body", () => {
    expect(drawn(undefined)).toBe(drawn("regular"));
    expect(drawn("kit")).toBe(drawn("regular"));
    expect(drawn("tall")).not.toBe(drawn("regular"));
  });

  it("grows the tiny body in a small slot, and no other body", () => {
    expect(smallSlotGrowth("tiny")).toBeGreaterThan(1);
    for (const body of ["regular", "tall", "squat", "ball", "big", undefined]) expect(smallSlotGrowth(body), String(body)).toBe(1);
  });
});

describe("a tako's face", () => {
  it("shows the face of the bot's state", () => {
    expect(stateFace("idle")).toBe("content");
    expect(stateFace("working")).toBe("working");
    expect(stateFace("blocked")).toBe("sideEye");
    expect(stateFace("finished")).toBe("happy");
    expect(stateFace("failed")).toBe("crying");
    expect(stateFace("sleeping")).toBe("asleep");
    expect(stateFace("curious")).toBe("peek");
  });

  it("peeks at the pointer when calm, and keeps a busy face under it", () => {
    expect(stateFace("idle", true)).toBe("peek");
    expect(stateFace("working", true)).toBe("working");
  });

  it("shuts its eyes for a blink and opens them again", () => {
    const { animator, run } = tako("working");
    run(1);
    animator.blink();
    run(0.11);
    expect(animator.frame().face.eyesOpen).toBeLessThan(0.1);
    run(0.3);
    expect(animator.frame().face.eyesOpen).toBe(1);
  });
});

describe("a tako's moves", () => {
  it("starts and ends every move on the standing drawing", () => {
    for (const name of MOVE_NAMES) {
      expect(moves[name].keyAt(0).outline, name).toEqual(REST.outline);
      expect(moves[name].keyAt(moves[name].seconds).outline, name).toEqual(REST.outline);
    }
  });

  it("plays the move each state asks for", () => {
    const plays: [MarkState, MoveName | null][] = [
      ["idle", null], ["sleeping", null], ["working", "head-bob"], ["thinking", "head-bob"], ["blocked", "sway"], ["finished", "hop"],
      ["celebrate", "jump-flip"], ["failed", "flops-over"], ["curious", "looks-behind"], ["searching", "looks-behind"],
    ];
    for (const [state, move] of plays) {
      const { run, playing } = tako(state);
      run(FRAME);
      expect(playing(), state).toBe(move);
    }
  });

  it("plays a finished bot's hop once and then stands, while a working bot keeps bobbing", () => {
    const done = tako("finished");
    done.run(moves.hop.seconds + 0.5);
    expect(done.playing()).toBeNull();
    expect(done.animator.frame().key.outline).toEqual(REST.outline);
    const busy = tako("working");
    busy.run(10);
    expect(busy.playing()).toBe("head-bob");
  });

  it("goes back to what its state plays after a reaction", () => {
    const { director, run, playing } = tako("working");
    run(1);
    director.play("fast-bounce");
    run(moves["head-bob"].seconds + moves["fast-bounce"].seconds);
    expect(playing()).toBe("head-bob");
  });

  it("loops with no seam: a long run never steps further than one pass of its move", () => {
    for (const [state, move] of [["working", "head-bob"], ["blocked", "sway"], ["curious", "looks-behind"]] as const) {
      const { run, outlines } = tako(state);
      run(12);
      expect(largestStep(outlines), state).toBeLessThanOrEqual(ownStep(move) + 0.1);
    }
  });

  it("never jumps when the state changes in the middle of a move", () => {
    const changes: [MarkState, MarkState][] = [
      ["working", "idle"], ["working", "finished"], ["blocked", "working"], ["curious", "idle"], ["failed", "idle"], ["failed", "working"],
      ["celebrate", "idle"], ["finished", "failed"], ["blocked", "celebrate"],
    ];
    const moveOf = (state: MarkState) => tako(state).playing();
    for (const [from, to] of changes) {
      for (const after of [0.3, 0.8, 1.4, 2.2]) {
        const { director, run, outlines } = tako(from);
        run(after);
        director.setState(to);
        run(7);
        const own = Math.max(...[moveOf(from), moveOf(to)].map((m) => (m ? ownStep(m) : 0)));
        expect(largestStep(outlines), `${from} → ${to} after ${after} s`).toBeLessThanOrEqual(own + 1);
        if (to === "idle") expect(outlines.at(-1), `${from} → ${to} after ${after} s`).toEqual(REST.outline);
      }
    }
  });
});

describe("room", () => {
  const drawnEdges = (name: MoveName, body: "regular" | "tall", room: Room) => {
    const fit = fitFor(moves[name], body, room);
    return Array.from({ length: Math.round(moves[name].seconds * 60) + 1 }, (_, f) => {
      const key = moves[name].keyAt(f * FRAME), shift = shiftInRoom(key, body, fit, room), pts = onBody(key, body).outline.map((p) => [0.75 * (p[0] - FLOOR[0]) + shift[0], 0.75 * (p[1] - FLOOR[1]) - 1.5 + shift[1]]);
      return { top: Math.min(...pts.map((p) => p[1]!)), left: Math.min(...pts.map((p) => p[0]!)) };
    });
  };

  it("keeps a hop, a flip and a flop inside a list's edges, and standing where it stands", () => {
    const room: Room = [20, 12, 20, 12];
    for (const body of ["regular", "tall"] as const) {
      for (const name of ["hop", "jump-flip", "flops-over"] as const) {
        const edges = drawnEdges(name, body, room), standing = drawnEdges(name, body, ANY_ROOM)[0]!;
        for (const { top, left } of edges) {
          expect(top, `${body} ${name}`).toBeGreaterThan(Math.min(-82 - 12, standing.top));
          expect(left, `${body} ${name}`).toBeGreaterThan(-42 - 20);
        }
        expect(edges[0], `${body} ${name}`).toEqual(standing);
      }
    }
  });

  it("hops full height when there is room to spare", () => {
    expect(fitFor(moves.hop, "regular", ANY_ROOM)).toEqual([1, 1]);
    expect(drawnEdges("hop", "regular", [100, 100, 100, 100])).toEqual(drawnEdges("hop", "regular", ANY_ROOM));
  });
});

describe("reduced motion", () => {
  it("draws a busy bot's tako standing, with no frames asked for", () => {
    document.documentElement.dataset.reducedMotion = "true";
    const frames = vi.fn();
    vi.stubGlobal("requestAnimationFrame", frames);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(DuskMark, { colour: "#604878", size: 48, state: "working", animated: true })));
    expect(host.querySelector("use")).toBeNull();
    expect(host.querySelector("svg path")).not.toBeNull();
    expect(frames).not.toHaveBeenCalled();
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.reducedMotion;
  });
});
