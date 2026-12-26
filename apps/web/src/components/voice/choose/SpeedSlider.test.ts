import { beforeEach, describe, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { speedScale } from "./SpeedSlider";

beforeEach(() => setLocale("en"));

describe("the speed slider's stops", () => {
  it("marks a range at its ends and at each quarter between, and reads the speed as a number", () => {
    const scale = speedScale({ kind: "range", min: 0.5, max: 1.5, step: 0.05 }, 1);
    expect(scale.dots).toEqual([0.5, 0.75, 1, 1.25, 1.5]);
    expect([scale.minPosition, scale.maxPosition, scale.positionStep, scale.position]).toEqual([0.5, 1.5, 0.05, 1]);
    expect([scale.label(1), scale.label(1.25), scale.label(0.85)]).toEqual(["1.0x", "1.25x", "0.85x"]);
    expect(scale.speedAt(0.8500000000000001)).toBe(0.85);
  });

  it("leaves out a quarter mark that would sit on top of an end", () => {
    expect(speedScale({ kind: "range", min: 0.7, max: 1.2, step: 0.05 }, 1).dots).toEqual([0.7, 1, 1.2]);
  });

  it("rests at the nearest end when the saved speed is outside what the service allows", () => {
    expect(speedScale({ kind: "range", min: 0.5, max: 1.5, step: 0.05 }, 2).position).toBe(1.5);
    expect(speedScale({ kind: "range", min: 0.5, max: 1.5, step: 0.05 }, 0.25).position).toBe(0.5);
  });

  it("has one place per stop for a service with fixed speeds, and rests on the nearest", () => {
    const scale = speedScale({ kind: "stops", stops: [0.75, 1, 1.25] }, 1.2);
    expect(scale.dots).toEqual([0, 1, 2]);
    expect(scale.position).toBe(2);
    expect([scale.speedAt(0), scale.speedAt(2)]).toEqual([0.75, 1.25]);
    expect(scale.label(0)).toBe("0.75x");
  });

  it("offers Slower, Normal and Faster for a service with no speed number", () => {
    const scale = speedScale({ kind: "words" }, 0.9);
    expect(scale.dots).toEqual([0, 1, 2]);
    expect(scale.position).toBe(0);
    expect([scale.label(0), scale.label(1), scale.label(2)]).toEqual(["Slower", "Normal", "Faster"]);
    expect([scale.speedAt(0), scale.speedAt(1), scale.speedAt(2)]).toEqual([0.9, 1, 1.15]);
  });
});
