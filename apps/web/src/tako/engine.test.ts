// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { MarkState } from "../components/atoms/tako/mascot-engine";
import { TakoMark } from "../components/atoms/tako/mascot-view";
import { createAnimator } from "./animator";
import { createDirector } from "./director";
import { takoMarkup } from "./draw";
import { stillTakoMarkup } from "./engine";
import { stateFace, type FaceLook } from "./faces";
import { MOVE_NAMES, loadMove, type Move, type MoveName } from "./moves";
import type { Point } from "./puppet/key";
import { REST } from "./puppet/rest";
import { onBody } from "./puppet/style";
import { ANY_ROOM, fitFor, shiftInRoom, type Room } from "./room";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FRAME = 1 / 60;
const moves = {} as Record<MoveName, Move>;
beforeAll(async () => {
  for (const name of MOVE_NAMES) moves[name] = await loadMove(name);
});

const largestStep = (outlines: readonly Point[][]) => {
  let largest = 0;
  for (let f = 1; f < outlines.length; f += 1) {
    outlines[f]!.forEach((p, i) => { largest = Math.max(largest, Math.hypot(p[0] - outlines[f - 1]![i]![0], p[1] - outlines[f - 1]![i]![1])); });
  }
  return largest;
};

const ownStep = (name: MoveName) => largestStep(Array.from({ length: Math.round(moves[name].seconds * 60) + 1 }, (_, f) => moves[name].keyAt(f * FRAME).outline));

function tako(first: MarkState) {
  const animator = createAnimator(stateFace(first)), director = createDirector(animator, first), outlines: Point[][] = [];
  const playing = () => animator.status().move, seen = new Set<MoveName>();
  const run = (seconds: number) => {
    for (let left = Math.round(seconds / FRAME); left > 0; left -= 1) {
      director.advance(FRAME);
      animator.advance(FRAME);
      outlines.push(animator.frame().key.outline);
      const move = playing();
      if (move) seen.add(move);
    }
  };
  return { animator, director, run, outlines, playing, seen };
}

describe("tako bodies", () => {
  const drawn = (body?: string | null) => stillTakoMarkup("idle", { ink: "#604878", body }, "test");

  it("stands a bot with no saved body, or one no version draws, on the regular body", () => {
    expect(drawn(undefined)).toBe(drawn("regular"));
    expect(drawn("kit")).toBe(drawn("regular"));
    expect(drawn("tall")).not.toBe(drawn("regular"));
  });

  it("grows the tiny body in a small slot, and no other body", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const growth = (body: string, size: number) => {
      act(() => root.render(createElement(TakoMark, { colour: "#604878", size, body, animated: false })));
      const scale = /^scale\(([\d.]+)\)$/.exec(host.querySelector("svg > g")?.getAttribute("transform") ?? "");
      return scale ? Number(scale[1]) : 1;
    };
    expect(growth("tiny", 44)).toBeGreaterThan(1);
    expect(growth("tiny", 96)).toBe(1);
    for (const body of ["regular", "tall", "squat", "ball", "big"]) expect(growth(body, 44), body).toBe(1);
    act(() => root.unmount());
    host.remove();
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
    expect(animator.frame().face.eyesOpen).toBe(1);
    animator.blink();
    const open: number[] = [];
    for (let f = 0; f < 60; f += 1) {
      run(FRAME);
      open.push(animator.frame().face.eyesOpen);
    }
    expect(Math.min(...open)).toBeLessThan(0.1);
    expect(open.at(-1)).toBe(1);
  });

  it("never pops its eyes open or swaps faces with them open when a change of face turns back part-way", () => {
    for (const turns of [[0.05], [0.1], [0.15], [0.2], [0.1, 0.05], [0.05, 0.2]]) {
      const animator = createAnimator("content"), seen: FaceLook[] = [animator.frame().face];
      const run = (seconds: number) => {
        for (let left = Math.round(seconds / FRAME); left > 0; left -= 1) {
          animator.advance(FRAME);
          seen.push(animator.frame().face);
        }
      };
      animator.setFace("peek");
      turns.forEach((after, i) => {
        run(after);
        animator.setFace(i % 2 ? "peek" : "content");
      });
      run(1);
      seen.slice(1).forEach((now, f) => {
        const was = seen[f]!;
        expect(Math.abs(now.eyesOpen - was.eyesOpen), `${turns} frame ${f}`).toBeLessThan(0.25);
        if (now.face !== was.face) expect(Math.max(now.eyesOpen, was.eyesOpen), `${turns} frame ${f}`).toBeLessThan(0.25);
      });
      expect(seen.at(-1), String(turns)).toEqual({ face: turns.length % 2 ? "content" : "peek", eyesOpen: 1 });
    }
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
      ["idle", null], ["sleeping", null], ["working", "head-bob"], ["thinking", "head-bob"], ["blocked", "sway"],
      ["celebrate", "jump-flip"], ["failed", "flops-over"], ["curious", "looks-behind"], ["searching", "looks-behind"],
    ];
    for (const [state, move] of plays) {
      const { run, playing } = tako(state);
      run(FRAME);
      expect(playing(), state).toBe(move);
    }
  });

  it("plays one move for a finished bot and then stands", () => {
    const { animator, run, seen } = tako("finished");
    run(6);
    expect(seen.size).toBe(1);
    expect(animator.frame().key.outline).toEqual(REST.outline);
  });

  it("finishes with another move than the time before", () => {
    const { director, run, seen } = tako("idle");
    let before: MoveName | undefined;
    for (let turn = 0; turn < 12; turn += 1) {
      seen.clear();
      director.setState("finished");
      run(3);
      const [move] = seen;
      expect(move).not.toBe(before);
      before = move;
      director.setState("idle");
      run(1);
    }
  });

  it("changes a long working bot to other moves now and then, through standing, and bobs most of the time", () => {
    const { animator, director, run, seen } = tako("working");
    let bobbing = 0, was: MoveName | null = null;
    for (let f = 0; f < 120 * 60; f += 1) {
      if (f % 180 === 0) director.setState(f % 360 ? "reading" : "coding");
      const stood = animator.status().standing;
      run(FRAME);
      const move = animator.status().move;
      if (move && move !== was) expect(stood, `${was} → ${move} at frame ${f}`).toBe(f > 0);
      if (move) was = move;
      if (move === "head-bob") bobbing += 1;
    }
    expect(seen.size).toBeGreaterThan(2);
    expect(bobbing).toBeGreaterThan(60 * 60);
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
      run(7);
      expect(largestStep(outlines), state).toBeLessThanOrEqual(ownStep(move) + 0.1);
    }
  });

  it("leaves looks-behind turned away only as the move itself turns, and stays standing once it stands", () => {
    const behind = moves["looks-behind"], apart = (a: readonly Point[], b: readonly Point[]) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i]![0], p[1] - b[i]![1])));
    for (let change = 0; change <= Math.round(behind.seconds / FRAME); change += 2) {
      const { animator, director, run } = tako("curious");
      run(change * FRAME);
      director.setState("idle");
      let stood = false;
      for (let f = change + 1; f <= change + 4 * 60; f += 1) {
        run(FRAME);
        const key = animator.frame().key;
        if (key.faceOn < 0.5) expect(apart(key.outline, behind.keyAt((f * FRAME) % behind.seconds).outline), `changed at frame ${change}, frame ${f}`).toBeLessThan(1e-6);
        const standing = apart(key.outline, REST.outline) < 1e-9;
        expect(stood && !standing, `changed at frame ${change}, frame ${f}`).toBe(false);
        stood ||= standing;
      }
      expect(stood, `changed at frame ${change}`).toBe(true);
    }
  });

  it("never jumps when the state changes in the middle of a move", () => {
    const changes: [MarkState, MarkState][] = [
      ["working", "idle"], ["working", "finished"], ["blocked", "working"], ["curious", "idle"], ["failed", "idle"], ["failed", "working"],
      ["celebrate", "idle"], ["finished", "failed"], ["blocked", "celebrate"],
    ];
    for (const [from, to] of changes) {
      for (const after of [0.3, 0.8, 1.4, 2.2]) {
        const { director, run, outlines, seen } = tako(from);
        run(after);
        director.setState(to);
        run(7);
        const own = Math.max(...[...seen].map(ownStep));
        expect(largestStep(outlines), `${from} → ${to} after ${after} s`).toBeLessThanOrEqual(own + 1);
        if (to === "idle") expect(outlines.at(-1), `${from} → ${to} after ${after} s`).toEqual(REST.outline);
      }
    }
  });
});

describe("room", () => {
  const placedBy = (markup: string) => {
    const steps = [...(/^<g transform="([^"]*)"/.exec(markup)?.[1] ?? "").matchAll(/(translate|scale)\(([^)]*)\)/g)]
      .map(([, kind, args]) => ({ kind, by: args!.trim().split(/[\s,]+/).map(Number) }));
    return (p: Point): Point => steps.reduceRight<Point>((q, { kind, by }) => (kind === "scale" ? [q[0] * by[0]!, q[1] * (by[1] ?? by[0]!)] : [q[0] + by[0]!, q[1] + (by[1] ?? 0)]), p);
  };
  const CALM: FaceLook = { face: "content", eyesOpen: 1 };
  const drawnEdges = (name: MoveName, body: "regular" | "tall", room: Room) => {
    const fit = fitFor(moves[name], body, room);
    return Array.from({ length: Math.round(moves[name].seconds * 60) + 1 }, (_, f) => {
      const key = moves[name].keyAt(f * FRAME), place = placedBy(takoMarkup({ key, face: CALM, around: null }, { ink: "#604878", body }, "room", shiftInRoom(key, body, fit, room)));
      const pts = onBody(key, body).outline.map(place);
      return { top: Math.min(...pts.map((p) => p[1])), left: Math.min(...pts.map((p) => p[0])) };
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
    act(() => root.render(createElement(TakoMark, { colour: "#604878", size: 48, state: "working", animated: true })));
    expect(host.querySelector("use")).toBeNull();
    expect(host.querySelector("svg path")).not.toBeNull();
    expect(frames).not.toHaveBeenCalled();
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.reducedMotion;
  });
});
