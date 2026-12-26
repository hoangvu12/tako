import { afterEach, expect, it } from "vite-plus/test";
import { forgetWorkspaceAnswers, noteWorkspaceAnswer, onWorkspaceAnswer, placeAnswered, workspaceAnsweredAt } from "./reachability";

afterEach(() => forgetWorkspaceAnswers());

it("counts the place's own answers, never the edge's", () => {
  expect(placeAnswered({ status: 200 })).toBe(true);
  expect(placeAnswered({ status: 404 })).toBe(true);
  expect(placeAnswered({ status: 502 })).toBe(false);
});

it("keeps when the place last answered, telling listeners at most once a second", () => {
  const heard: number[] = [];
  const stop = onWorkspaceAnswer((at) => heard.push(at));
  noteWorkspaceAnswer(1_000);
  noteWorkspaceAnswer(1_500);
  noteWorkspaceAnswer(2_100);
  stop();
  expect(heard).toEqual([1_000, 2_100]);
  expect(workspaceAnsweredAt()).toBe(2_100);
  forgetWorkspaceAnswers();
  expect(workspaceAnsweredAt()).toBeNull();
});
