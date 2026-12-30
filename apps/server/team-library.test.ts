import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  fetchGithubTeam,
  githubManifestUrls,
} from "./team-library.ts";

const manifest = {
  format: "tako.team",
  version: 2,
  team: {
    name: "Engineering",
    members: [
      {
        key: "lead",
        name: "Ada",
        title: "Tech Lead",
        description: "Coordinates the work",
        appearance: { color: "purple" },
      },
    ],
  },
};

function response(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("a team from a GitHub link", () => {
  it("normalizes public GitHub repository, blob, and raw links", () => {
    expect(githubManifestUrls("https://github.com/acme/team")).toEqual([
      "https://raw.githubusercontent.com/acme/team/main/botmrr.md",
      "https://raw.githubusercontent.com/acme/team/main/team.md",
      "https://raw.githubusercontent.com/acme/team/master/botmrr.md",
      "https://raw.githubusercontent.com/acme/team/master/team.md",
    ]);
    expect(githubManifestUrls("https://github.com/acme/team/blob/main/presets/seo.json")).toEqual([
      "https://raw.githubusercontent.com/acme/team/main/presets/seo.json",
    ]);
    expect(githubManifestUrls("https://raw.githubusercontent.com/acme/team/main/presets/seo.json")).toEqual([
      "https://raw.githubusercontent.com/acme/team/main/presets/seo.json",
    ]);
    expect(() => githubManifestUrls("http://example.com/team.json")).toThrow("public HTTPS GitHub");
    expect(() => githubManifestUrls("https://github.com/acme/team/blob/main/run.sh")).toThrow("Markdown playbook");
  });

  it("falls back from main to master for a repository link", async () => {
    const playbook = readFileSync(join(import.meta.dirname, "..", "..", "packages", "shared", "package-fixtures", "legacy-botmrr.v1.md"), "utf8");
    const fetcher = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/master/team.md") ? new Response(playbook) : response({}, 404),
    ) as unknown as typeof fetch;

    const loaded = await fetchGithubTeam("https://github.com/acme/team", fetcher);
    if (loaded.format !== "tako.package") throw new Error("expected a playbook");
    expect(loaded.package.name).toBe("Signal Desk");
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it.each([1, 2])("loads a plain team file of version %i from its own link", async (version) => {
    const fetcher = (async () => response({ ...manifest, version })) as unknown as typeof fetch;
    const loaded = await fetchGithubTeam("https://github.com/acme/team/blob/main/presets/seo.json", fetcher);
    if (loaded.format !== "tako.team") throw new Error("expected a team file");
    expect(loaded.team.members[0]?.name).toBe("Ada");
  });

  it("refuses a team file in another app's format", async () => {
    const fetcher = (async () => response({ ...manifest, format: "other.team" })) as unknown as typeof fetch;
    await expect(fetchGithubTeam("https://github.com/acme/team/blob/main/presets/seo.json", fetcher)).rejects.toThrow("not a Tako team file");
  });

  it("says a repository has no team file, and names GitHub's answer for a link to one file", async () => {
    const nothing = (async () => response({}, 404)) as unknown as typeof fetch;
    await expect(fetchGithubTeam("https://github.com/acme/team", nothing)).rejects.toMatchObject({ status: 404, message: expect.stringContaining("was found in that repository") });
    await expect(fetchGithubTeam("https://github.com/acme/team/blob/main/team.md", nothing)).rejects.toThrow("GitHub returned HTTP 404");
  });

  it("loads a shared team file (package v2) from GitHub as a file, without its claimed publisher", async () => {
    const shared = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "packages", "shared", "package-fixtures", "full-team.v2.json"), "utf8"));
    const fetcher = vi.fn(async () => response(shared)) as unknown as typeof fetch;
    const loaded = await fetchGithubTeam("https://github.com/acme/team/blob/main/sales-desk-1.3.0.tako.json", fetcher);
    if (loaded.format !== "tako.package" || loaded.version !== 2) throw new Error("expected a shared team");
    expect(loaded.package.team?.name).toBe("Sales desk");
    expect(loaded.package.publisher).toBeUndefined();
  });
});
