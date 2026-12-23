import { expect, it } from "vite-plus/test";
import { linksPullRequest, pullRequestAddress } from "./pull-request.ts";

it("takes only an owner, repo and number GitHub could have", () => {
  expect(pullRequestAddress("birch", "tide-times", "118")).toEqual({ owner: "birch", repo: "tide-times", number: 118 });
  for (const [owner, repo, number] of [
    ["--web", "tide-times", "118"], ["birch/x", "tide-times", "118"], ["birch", "..", "118"], ["birch", "tide times", "118"],
    ["birch", "tide-times", "0"], ["birch", "tide-times", "118 --web"], ["birch", "tide-times", null],
  ] as const) expect(pullRequestAddress(owner, repo, number), `${owner}/${repo}#${number}`).toBeNull();
});

it("finds the one pull request a text links, whatever its case", () => {
  const text = "Both are up: https://github.com/Birch/tide-times/pull/118/files and https://github.com/birch/other/issues/4.";
  expect(linksPullRequest(text, { owner: "birch", repo: "Tide-Times", number: 118 })).toBe(true);
  expect(linksPullRequest(text, { owner: "birch", repo: "tide-times", number: 11 })).toBe(false);
  expect(linksPullRequest(text, { owner: "birch", repo: "other", number: 4 })).toBe(false);
});
