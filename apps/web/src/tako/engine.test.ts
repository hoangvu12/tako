import { describe, expect, it } from "vite-plus/test";
import type { MarkState } from "../components/mascot-engine";
import { takoLookId } from "../../../../packages/shared/tako-looks";
import { BRIDGE_SECONDS, createAnimator } from "./animator";
import { createDirector, seedOf, settledFace } from "./director";
import { RESTING, smallSlotGrowth, takoMarkup } from "./draw";
import { stillTakoMarkup } from "./engine";
import { faceLook } from "./faces";

const FRAME = 1 / 60;

function tako(first: MarkState = "idle", seedText = "nova") {
  const animator = createAnimator();
  const director = createDirector(animator, first, { seed: seedOf(seedText), small: true, resting: first === "idle" });
  const run = (seconds: number) => {
    for (let left = Math.round(seconds / FRAME); left > 0; left -= 1) {
      director.advance(FRAME);
      animator.advance(FRAME);
    }
  };
  const start = (state: MarkState) => {
    director.setState(state);
    director.setResting(false);
  };
  return { animator, director, run, start, clip: () => animator.status().clip, face: () => faceLook(director.state, animator.frame()).face };
}

describe("tako looks", () => {
  it("draws an unknown or older body id as the plain tako", () => {
    expect(takoLookId("kit")).toBe("plain");
    expect(takoLookId(undefined)).toBe("plain");
    expect(takoLookId("top-hat")).toBe("top-hat");
  });
});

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
  const stillFace = (state: MarkState) => faceLook(state, { face: settledFace(state), faceChange: null, lidsShut: 0, degrees: [0, 0, 0] }).face;

  it("rests with closed eyes and opens them only to watch you", () => {
    expect(stillFace("idle")).toBe("content");
    expect(stillFace("blocked")).toBe("sideEye");
  });

  it("shows what a turn came to", () => {
    expect(stillFace("finished")).toBe("happy");
    expect(stillFace("failed")).toBe("crying");
    expect(stillFace("working")).toBe("working");
    expect(stillFace("sleeping")).toBe("asleep");
  });

  it("keeps a busy tako's eyes open through a calm beat, and closes them for calm at rest", () => {
    const calm = (state: MarkState) => faceLook(state, { face: "calm", faceChange: null, lidsShut: 0, degrees: [0, 0, 0] });
    for (const state of ["working", "thinking", "streaming", "searching"] as const) {
      expect(calm(state).face, state).toBe("working");
      expect(calm(state).eyesOpen, state).toBeGreaterThan(0.5);
    }
    expect(calm("idle").face).toBe("content");
    expect(calm("listening").face).toBe("content");
  });

  it("draws a pinned face as the nearest face there is", () => {
    expect(stillFace("curious")).toBe("peek");
    expect(stillFace("suspicious")).toBe("sideEye");
    expect(stillFace("scared")).toBe("sideEye");
    expect(stillFace("drowsy")).toBe("asleep");
    expect(stillFace("proud")).toBe("content");
  });

  it("peeks with one eye when the pointer rests on a resting tako, and shuts it again after", () => {
    const { animator, director, face } = tako();
    director.setHovered(true);
    for (let i = 0; i < 30; i += 1) animator.advance(FRAME);
    expect(face()).toBe("peek");
    director.setHovered(false);
    for (let i = 0; i < 30; i += 1) animator.advance(FRAME);
    expect(face()).toBe("content");
    expect(animator.status().settled).toBe(true);
  });

  it("shuts open eyes to a dash for a blink", () => {
    const { animator, director, start, run } = tako();
    start("working");
    run(1);
    const before = faceLook(director.state, animator.frame());
    expect(before.face).toBe("working");
    animator.blink();
    run(0.11);
    expect(faceLook(director.state, animator.frame()).eyesOpen).toBeLessThan(0.1);
    run(0.3);
    expect(faceLook(director.state, animator.frame()).eyesOpen).toBe(before.eyesOpen);
  });
});

describe("a tako's movement", () => {
  it("glides from rest into a working clip over the bridge, then plays it", () => {
    const { animator, start, run } = tako();
    start("working");
    const aim = animator.status().bridgeTo;
    expect(aim).toMatch(/^work\d$/);
    run(BRIDGE_SECONDS + FRAME);
    expect(animator.status()).toMatchObject({ clip: aim, bridgeTo: null, playing: true });
  });

  it("gives one bot the same clips every time, in an order of its own", () => {
    const clipsOf = (seedText: string) => {
      const { start, run, clip } = tako("idle", seedText);
      start("working");
      const seen: string[] = [];
      for (let i = 0; i < 40; i += 1) {
        run(1);
        if (seen.at(-1) !== clip()) seen.push(clip());
      }
      return seen;
    };
    expect(clipsOf("nova")).toEqual(clipsOf("nova"));
    expect(clipsOf("nova").length).toBeGreaterThan(3);
    expect(clipsOf("nova")).not.toEqual(clipsOf("quill"));
  });

  it("moves to the next working clip when the kind of work changes, and never stops the one it is in for the same clip", () => {
    const { animator, director, start, run, clip } = tako();
    start("reading");
    run(1);
    const first = clip();
    director.setState("running");
    expect(animator.status().bridgeTo).toMatch(/^work\d$/);
    expect(animator.status().bridgeTo).not.toBe(first);
    run(1);
    director.setState("surprised");
    run(1);
    const before = animator.status();
    director.setState("bored");
    expect(animator.status()).toMatchObject({ clip: before.clip, clipTime: before.clipTime, bridgeTo: null });
  });

  it("starts a fresh glide from where it is when a change interrupts a glide", () => {
    const { animator, director, start, run } = tako();
    start("working");
    run(2);
    director.setState("streaming");
    run(0.17);
    const midway = animator.frame();
    director.setState("blocked");
    expect(animator.status()).toMatchObject({ bridgeTo: "stuck1", clipTime: 0 });
    expect(animator.frame().degrees).toEqual(midway.degrees);
    expect(animator.frame().move).toEqual(midway.move);
  });

  it("turns each frame by a few degrees at most through a quick working, idle, working, finished flicker", () => {
    const { animator, director, start } = tako();
    start("working");
    let last = animator.frame().degrees, worst = 0;
    for (let frame = 1; frame <= 400; frame += 1) {
      if (frame === 78) director.setState("idle");
      if (frame === 90) director.setState("working");
      if (frame === 186) director.setState("finished");
      director.advance(FRAME);
      animator.advance(FRAME);
      const now = animator.frame().degrees;
      worst = Math.max(worst, ...now.map((angle, axis) => Math.abs(angle - last[axis]!)));
      last = now;
    }
    expect(worst).toBeLessThan(6.1);
  });

  it("glides from a glance into work without a jump", () => {
    const { animator, director, run } = tako();
    animator.look("left");
    run(0.25);
    director.setState("working");
    director.setResting(false);
    let last = animator.frame(), worst = 0;
    for (let frame = 1; frame <= 60; frame += 1) {
      director.advance(FRAME);
      animator.advance(FRAME);
      const now = animator.frame();
      worst = Math.max(worst, ...now.degrees.map((angle, axis) => Math.abs(angle - last.degrees[axis]!)), ...now.move.map((at, axis) => 40 * Math.abs(at - last.move[axis]!)));
      last = now;
    }
    expect(worst).toBeLessThan(6.1);
  });

  it("lands at rest from work and then turns to a held gaze without a jump", () => {
    const { animator, director, run, start } = tako();
    start("working");
    animator.setGaze([1, -1]);
    run(1);
    director.setState("idle");
    director.setResting(true);
    let last = animator.frame().degrees, worst = 0;
    for (let frame = 1; frame <= 120; frame += 1) {
      director.advance(FRAME);
      animator.advance(FRAME);
      const now = animator.frame().degrees;
      worst = Math.max(worst, ...now.map((angle, axis) => Math.abs(angle - last[axis]!)));
      last = now;
    }
    expect(last[1]).toBeCloseTo(18, 0);
    expect(worst).toBeLessThan(6.1);
  });

  it("celebrates a finished turn with its two clips, smiling, then goes idle by itself", () => {
    const { director, start, run, clip, face } = tako();
    start("finished");
    run(1);
    expect(clip()).toBe("done2");
    expect(face()).toBe("happy");
    run(2);
    expect(clip()).toBe("done1");
    run(4);
    expect(director.state).toBe("idle");
    expect(face()).toBe("content");
  });

  it("cries over a failed turn for three seconds, then goes idle", () => {
    const { director, start, run, face } = tako();
    start("failed");
    run(1);
    expect(face()).toBe("crying");
    run(3);
    expect(director.state).toBe("idle");
  });

  it("grows drowsy after waiting on you for two minutes", () => {
    const { director, start, run, face } = tako();
    start("blocked");
    run(119);
    expect(director.state).toBe("blocked");
    expect(face()).toBe("sideEye");
    run(2);
    expect(director.state).toBe("drowsy");
    expect(face()).toBe("asleep");
  });

  it("cries over a failed turn once, however often it is told the turn failed", () => {
    const { director, start, run } = tako();
    start("failed");
    run(4);
    director.setState("failed");
    run(1);
    expect(director.state).toBe("idle");
  });

  it("plays a failed turn's cry whole when the turn fails in the frame a working clip ends", () => {
    const { animator, director, start, run, face } = tako();
    start("working");
    run(0.5);
    const loops = animator.status().loops;
    while (animator.status().loops === loops) {
      director.advance(FRAME);
      animator.advance(FRAME);
    }
    director.setState("failed");
    run(1);
    expect(director.state).toBe("failed");
    expect(face()).toBe("crying");
  });

  it("stays drowsy when told again that its bot waits on you, and leaves when the bot does something else", () => {
    const { director, start, run } = tako();
    start("blocked");
    run(121);
    director.setState("blocked");
    run(1);
    expect(director.state).toBe("drowsy");
    director.setState("working");
    director.setState("blocked");
    expect(director.state).toBe("blocked");
  });

  it("glides back upright to rest and then has nothing left to draw", () => {
    const { animator, director, start, run } = tako();
    start("working");
    run(1.5);
    director.setResting(true);
    expect(animator.status().settled).toBe(false);
    run(BRIDGE_SECONDS + FRAME);
    expect(animator.status()).toMatchObject({ resting: true, settled: true });
    expect(animator.frame()).toMatchObject(RESTING);
  });

  it("first appears mid-clip when its bot is already busy, with no glide", () => {
    const { animator } = tako("working");
    expect(animator.status()).toMatchObject({ bridgeTo: null, playing: true });
    expect(animator.status().clipTime).toBeGreaterThan(0);
  });

  it("follows the pointer only while resting", () => {
    const watched = tako(), unwatched = tako();
    watched.animator.setGaze([1, 0]);
    for (let i = 0; i < 120; i += 1) watched.animator.advance(FRAME);
    expect(watched.animator.frame().degrees[1]).toBeCloseTo(18, 1);
    for (const one of [watched, unwatched]) {
      one.start("working");
      one.run(1);
    }
    expect(watched.animator.frame().degrees).toEqual(unwatched.animator.frame().degrees);
  });

  it("spins once round on a poke and lands where it was", () => {
    const { animator } = tako();
    animator.poke("spin");
    for (let i = 0; i < 27; i += 1) animator.advance(FRAME);
    expect(animator.frame().degrees[1]).toBeCloseTo(180, 0);
    for (let i = 0; i < 30; i += 1) animator.advance(FRAME);
    expect(animator.frame().degrees).toEqual([0, 0, 0]);
    expect(animator.status().settled).toBe(true);
  });
});

describe("the tako drawing", () => {
  const working = { ...RESTING, face: "working" as const, eyesOpen: 1, eyeGrow: [1, 1] as [number, number] };

  it("draws a turned, squashed or zoomed pose differently from rest, for every body", () => {
    for (const body of ["regular", "tall", "squat", "ball", "tiny", "big"]) {
      const rest = takoMarkup(working, { ink: "#604878", body }, "test");
      expect(takoMarkup({ ...working, degrees: [0, 30, 0] }, { ink: "#604878", body }, "test"), body).not.toBe(rest);
      expect(takoMarkup({ ...working, degrees: [20, 0, 0] }, { ink: "#604878", body }, "test"), body).not.toBe(rest);
      expect(takoMarkup({ ...working, degrees: [0, 0, 15] }, { ink: "#604878", body }, "test"), body).not.toBe(rest);
      expect(takoMarkup({ ...working, squash: [1.1, 0.9] }, { ink: "#604878", body }, "test"), body).not.toBe(rest);
      expect(takoMarkup({ ...working, zoom: 0.5 }, { ink: "#604878", body }, "test"), body).not.toBe(rest);
    }
  });

  it("draws a full turn round the same as facing front, since a tako never shows its back", () => {
    const front = takoMarkup(working, { ink: "#604878" }, "test");
    expect(takoMarkup({ ...working, degrees: [0, 360, 0] }, { ink: "#604878" }, "test")).toBe(front);
    expect(takoMarkup({ ...working, degrees: [0, 180, 0] }, { ink: "#604878" }, "test")).toBe(front);
  });
});
