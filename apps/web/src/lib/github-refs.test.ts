import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { githubRefLabel, linkAlone, parseGithubUrl, splitShortRefs } from "./github-refs";

const render = (text: string) => renderToStaticMarkup(createElement(ChatMarkdown, { text }));

describe("parseGithubUrl", () => {
  it("reads pull requests, issues and commits", () => {
    expect(parseGithubUrl("https://github.com/goatedgrokbotalternative/duskbot/pull/2547")).toMatchObject({ kind: "pull", owner: "goatedgrokbotalternative", repo: "duskbot", number: 2547 });
    expect(parseGithubUrl("https://github.com/goatedgrokbotalternative/duskbot/issues/12#issuecomment-1")).toMatchObject({ kind: "issue", number: 12 });
    expect(parseGithubUrl("https://github.com/goatedgrokbotalternative/duskbot/pull/2547/files")).toMatchObject({ kind: "pull", number: 2547 });
    expect(parseGithubUrl("https://github.com/octo-org/sample-app/commit/68189CF0a1")).toMatchObject({ kind: "commit", sha: "68189cf0a1" });
  });

  it("leaves everything else alone", () => {
    for (const url of [
      "https://github.com/goatedgrokbotalternative/duskbot",
      "https://github.com/goatedgrokbotalternative/duskbot/pull/0",
      "https://github.com/goatedgrokbotalternative/duskbot/pull/abc",
      "https://gist.github.com/a/b/pull/1",
      "https://github.com.evil.example/a/b/pull/1",
      "https://example.com/a/b/pull/1",
      "javascript:alert(1)",
    ]) expect(parseGithubUrl(url), url).toBeNull();
  });
});

it("reads the address of a line that is one link and nothing else", () => {
  const link = "https://github.com/birch/tide-times/pull/118";
  for (const line of [link, ` ${link}\r`, `<${link}>`, `[#118](${link})`, `[[tides] Show \\[low\\] tide](${link})`, `**[#118](${link})**`, `_${link}_`, `### [#118](${link}) ###`]) expect(linkAlone(line), line).toBe(link);
  for (const line of [`See ${link}`, `${link} ${link}`, `- ${link}`, `[#118](${link}) is up`, `[![badge](https://example.com/a.png)](${link})`, ""]) expect(linkAlone(line), line).toBeNull();
});

describe("owner/repo#N in text", () => {
  it("finds a reference in running text", () => {
    const spans = splitShortRefs("fixed in goatedgrokbotalternative/duskbot#2547, see there.");
    expect(spans.map((span) => span.text)).toEqual(["fixed in ", "goatedgrokbotalternative/duskbot#2547", ", see there."]);
    expect(spans[1]!.ref).toMatchObject({ kind: "ref", url: "https://github.com/goatedgrokbotalternative/duskbot/issues/2547" });
  });

  it("ignores paths, URLs and plain #N", () => {
    for (const text of ["apps/web/src/lib/a#12", "https://x.example/a/b#3", "see #2547", "a/b#0", "~/a/b#5"]) {
      expect(splitShortRefs(text).some((span) => span.ref), text).toBe(false);
    }
  });

  it("labels by repository only when a message mixes them", () => {
    const ref = parseGithubUrl("https://github.com/a/app/pull/7")!;
    expect(githubRefLabel(ref, false)).toBe("#7");
    expect(githubRefLabel(ref, true)).toBe("app#7");
    const commit = parseGithubUrl("https://github.com/a/app/commit/68189cf0a1b2")!;
    expect(githubRefLabel(commit, false)).toBe("68189cf");
    expect(githubRefLabel(commit, true)).toBe("app@68189cf");
  });
});

describe("rendered references", () => {
  // the address shows in the link's hover card; a native title would open a second tooltip over it (05e37c059)
  it("draws a bare pull request URL as a left-to-right pill with no native tooltip", () => {
    const html = render("- سحب النافذة https://github.com/goatedgrokbotalternative/duskbot/pull/2547");
    expect(html).toContain('href="https://github.com/goatedgrokbotalternative/duskbot/pull/2547" target="_blank" rel="noreferrer" dir="ltr" data-github-ref="pull"');
    expect(html).not.toMatch(/<a [^>]*data-github-ref[^>]*\stitle=/);
    expect(html).toContain("<span>#2547</span>");
    expect(html).toContain("unicode-bidi:isolate");
  });

  it("qualifies labels when two repositories are mentioned", () => {
    const html = render("https://github.com/a/app/pull/7 and b/web#9");
    expect(html).toContain("<span>app#7</span>");
    expect(html).toContain("<span>web#9</span>");
    expect(html).toContain('href="https://github.com/b/web/issues/9"');
  });

  it("keeps a link the bot wrote words for, and code, as they are", () => {
    const html = render("[the drag fix](https://github.com/a/app/pull/7) and `a/app#8`");
    expect(html).toContain('<span class="chat-link-text">the drag fix</span></span></a>');
    expect(html).not.toContain("data-github-ref");
    expect(html).toContain("<code");
    expect(html).toContain("a/app#8");
  });

  it("leaves other links plain", () => {
    const html = render("see https://example.com/docs");
    expect(html).toContain('href="https://example.com/docs"');
    expect(html).not.toContain("data-github-ref");
  });
});
