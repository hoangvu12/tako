import { describe, expect, it } from "vite-plus/test";
import { MARK_STATES } from "../components/mascot-engine";
import { takoLookId } from "../../../../packages/shared/tako-looks";
import { takoMarkup } from "./draw";
import { BRIDGE_SECONDS, TakoPlayer, bridged, poseAt, stillPose, stillSnapshot, takoMotion, type TakoPose } from "./poses";

describe("tako looks", () => {
  it("draws an unknown or older body id as the plain tako", () => {
    expect(takoLookId("kit")).toBe("plain");
    expect(takoLookId(undefined)).toBe("plain");
    expect(takoLookId("top-hat")).toBe("top-hat");
  });
});

describe("tako bodies", () => {
  const drawn = (body?: string | null) => takoMarkup(stillPose("idle"), { ink: "#604878", body });

  it("stands a bot with no saved body, or one no version draws, on the regular body", () => {
    expect(drawn(undefined)).toBe(drawn("regular"));
    expect(drawn("kit")).toBe(drawn("regular"));
    expect(drawn("tall")).not.toBe(drawn("regular"));
  });

  it("draws the tiny body larger in a small slot, and no other body", () => {
    const inSlot = (body: string, smallSlot: boolean) => takoMarkup(stillPose("idle"), { ink: "#604878", body, smallSlot });
    expect(inSlot("tiny", true)).not.toBe(inSlot("tiny", false));
    for (const body of ["regular", "tall", "squat", "ball", "big"]) expect(inSlot(body, true), body).toBe(inSlot(body, false));
  });
});

describe("tako faces", () => {
  const faceOf = (state: string) => stillPose(takoMotion(state, false)).eye;

  it("rests with closed eyes and opens them only to watch you", () => {
    expect(faceOf("idle")).toBe("content");
    expect(faceOf("blocked")).toBe("sideEye");
    expect(faceOf("petted")).toBe("peek");
  });

  it("shows what a turn came to", () => {
    expect(faceOf("finished")).toBe("happy");
    expect(faceOf("failed")).toBe("crying");
    expect(faceOf("working")).toBe("working");
    expect(faceOf("sleeping")).toBe("asleep");
  });

  it("stands on the floor in every still", () => {
    for (const state of MARK_STATES) expect(stillPose(takoMotion(state, false)).y, state).toBeGreaterThanOrEqual(-0.5);
  });
});

describe("tako motions", () => {
  it("gives every mark state a motion", () => {
    for (const state of MARK_STATES) expect(() => poseAt(takoMotion(state, true), 0.5), state).not.toThrow();
  });

  it("shows the thinking dots only live at the size they read at, and never in a still", () => {
    expect(takoMotion("thinking", true)).toBe("thinking");
    expect(takoMotion("loading", false)).toBe("pondering");
    expect(stillPose(takoMotion("computing", false)).dots).toBe(0);
  });

  it("closes the eyes where a motion changes their shape", () => {
    const before = poseAt("finished", 0.1), after = poseAt("finished", 0.2);
    expect(before.eye).not.toBe(after.eye);
    let switchAt = 0.1;
    while (poseAt("finished", switchAt).eye === before.eye) switchAt += 0.001;
    expect(poseAt("finished", switchAt).open).toBeLessThan(0.2);
  });
});

describe("tako bridges", () => {
  const from = stillPose("sad"), to = stillPose("happy");

  it("starts from the pose on screen and lands on the new one", () => {
    expect(bridged(from, to, 0).earRaiseL).toBeCloseTo(from.earRaiseL);
    expect(bridged(from, to, 1)).toEqual(to);
  });

  it("swaps the eye shape in a blink", () => {
    expect(bridged(from, to, 0.49).eye).toBe(from.eye);
    expect(bridged(from, to, 0.51).eye).toBe(to.eye);
    expect(bridged(from, to, 0.5).open).toBeCloseTo(0);
  });

  it("never jumps when a player changes state", () => {
    const player = new TakoPlayer("sad", 0);
    const shown = player.frame(1);
    player.play("excited", 1);
    const next = player.frame(1 + 1 / 60);
    expect(Math.abs(next.y - shown.y)).toBeLessThan(1);
    expect(Math.abs(next.earRaiseL - shown.earRaiseL)).toBeLessThan(3);
    expect(player.frame(1 + BRIDGE_SECONDS + 0.01).eye).toBe(poseAt("excited", BRIDGE_SECONDS + 0.01).eye);
  });
});

describe("a tako at rest", () => {
  const FRAME = 1 / 60;
  const paint = { ink: "#604878" };
  const framesFrom = (player: TakoPlayer, from: number, seconds: number) => {
    const poses: TakoPose[] = [];
    for (let t = from + FRAME; t <= from + seconds; t += FRAME) poses.push(player.frame(t));
    return poses;
  };
  const worstStep = (poses: TakoPose[], key: "y" | "tilt" | "earRaiseL") =>
    Math.max(...poses.slice(1).map((pose, index) => Math.abs(pose[key] - poses[index]![key])));

  it("glides from mid-jump to the still drawing, then holds exactly that drawing", () => {
    const player = new TakoPlayer("finished", 0);
    const jumping = player.frame(0.75);
    expect(jumping.y).toBeLessThan(-15);
    player.rest("idle", 0.75);
    const poses = [jumping, ...framesFrom(player, 0.75, BRIDGE_SECONDS + 0.1)];
    expect(worstStep(poses, "y")).toBeLessThan(2);
    expect(takoMarkup(poses.at(-1)!, paint)).toBe(takoMarkup(stillPose("idle"), paint));
    expect(player.moving).toBe(false);
  });

  it("wakes from the still drawing into the new motion without a jump", () => {
    const player = TakoPlayer.carryingOn(stillSnapshot("idle", null), 0);
    player.rest("idle", 0);
    const resting = player.frame(5);
    expect(takoMarkup(resting, paint)).toBe(takoMarkup(stillPose("idle"), paint));
    player.play("chilled", 5);
    const poses = [resting, ...framesFrom(player, 5, BRIDGE_SECONDS + 0.1)];
    expect(worstStep(poses, "earRaiseL")).toBeLessThan(5);
    expect(poses.at(-1)!.earRaiseL).toBeLessThan(-45);
    expect(player.moving).toBe(true);
  });

  it("carries on from the pose another mark was showing", () => {
    const old = new TakoPlayer("finished", 0);
    const jumping = old.frame(0.75);
    const next = TakoPlayer.carryingOn(old.snapshot(), 0.75);
    next.play("working", 0.75);
    expect(Math.abs(next.frame(0.75 + FRAME).y - jumping.y)).toBeLessThan(2);
  });

  it("starts a mark mounted busy part way into its loop", () => {
    expect(new TakoPlayer("working", 0, 0.5).frame(0)).toEqual(poseAt("working", 3));
  });
});

describe("tako reactions", () => {
  it("eases a running reaction out when another starts", () => {
    const player = new TakoPlayer("idle", 0);
    player.react("spin", 1);
    const swaying = player.frame(1.1);
    expect(Math.abs(swaying.tilt)).toBeGreaterThan(6);
    player.react("hop", 1.1);
    expect(Math.abs(player.frame(1.1 + 1 / 60).tilt - swaying.tilt)).toBeLessThan(2);
    expect(Math.abs(player.frame(1.1 + BRIDGE_SECONDS + 0.05).tilt)).toBeLessThan(0.01);
  });
});
