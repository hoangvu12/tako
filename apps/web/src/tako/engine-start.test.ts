// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vite-plus/test";
import type { MarkState } from "../components/mascot-engine";
import { createAnimator } from "./animator";
import { createDirector } from "./director";
import { holdTako, stillTakoMarkup, takoSourceId } from "./engine";
import { loadMove, type MoveName } from "./moves";

vi.stubGlobal("requestAnimationFrame", () => 0);
vi.stubGlobal("cancelAnimationFrame", () => {});

describe("a tako as it starts", () => {
  it.each<MarkState>(["sleeping", "working", "failed", "blocked"])("first draws a %s bot with its state's face", (state) => {
    const paint = { ink: "#ff8a00" }, who = `first-${state}`;
    const hold = holdTako(who, { state, paint });
    const still = document.createElementNS("http://www.w3.org/2000/svg", "g");
    still.innerHTML = stillTakoMarkup(state, paint, takoSourceId(who));
    expect(document.getElementById(takoSourceId(who))!.innerHTML).toBe(still.innerHTML);
    hold.release();
  });

  it("plays a reaction asked for while its state's move is still loading", async () => {
    const animator = createAnimator("working"), director = createDirector(animator, "searching"), played = new Set<MoveName | null>();
    director.play("hop");
    const step = () => {
      director.advance(1 / 60);
      animator.advance(1 / 60);
      played.add(animator.status().move);
    };
    step();
    await Promise.all([loadMove("hop"), loadMove("looks-behind")]);
    for (let f = 0; f < 4 * 60; f += 1) step();
    expect(played).toContain("hop");
  });
});
