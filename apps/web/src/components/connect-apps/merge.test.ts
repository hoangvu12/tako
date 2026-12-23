import { describe, expect, it } from "vite-plus/test";

import type { AppEntry } from "./catalog";
import { idsOf, mergeEntries } from "./merge";

const entry = (id: string, kind: AppEntry["kind"], label: string, patch: Partial<AppEntry> = {}): AppEntry =>
  ({ id, kind, label, description: `${label} from ${kind}`, categories: ["other"], icon: {}, ...patch });

// our own cards, as nativeEntries() lists them
const OWN: AppEntry[] = [
  entry("1password", "logins", "1Password", { categories: ["credentials"], website: "1password.com", icon: { image: "1password.svg" } }),
  entry("email", "native", "Email"),
  entry("x", "native", "X", { website: "x.com" }),
  entry("custom-mcp", "native", "Custom MCP"),
  entry("whop", "hosted", "Whop", { website: "whop.com" }),
  entry("agentcard", "hosted", "Agentcard", { website: "agentcard.sh" }),
];

describe("one row per app across our cards, the app list and the vendors' own servers", () => {
  it("folds our 1Password and the list's into our row, keeping our name and logo, with the list's as its second way", () => {
    const rows = mergeEntries([...OWN.slice(0, 1), entry("asana", "app", "Asana"), entry("_1password", "app", "1password")]);
    expect(rows.map((row) => row.id)).toEqual(["1password", "asana"]);
    expect(rows[0]).toMatchObject({ kind: "logins", label: "1Password", description: "1Password from logins", icon: { image: "1password.svg" }, app: "_1password" });
    expect(idsOf(rows[0]!)).toEqual(["1password", "_1password"]);
  });

  it("keeps a vendor's server and the list's app as one row named as our table names it, its MCP flavour folded in", () => {
    const rows = mergeEntries([
      entry("github_mcp", "app", "GitHub MCP"), entry("cal", "app", "Cal"), entry("github", "app", "GitHub"),
      entry("cal", "remote", "Cal.com", { website: "cal.com" }), entry("huggingface", "remote", "Hugging Face"), entry("hugging_face", "app", "Hugging Face"),
    ]);
    expect(rows.map((row) => [row.id, row.kind, row.label, row.remote, row.aliases])).toEqual([
      ["github", "app", "GitHub", undefined, ["github_mcp"]],
      ["cal", "app", "Cal.com", "cal", undefined],
      ["hugging_face", "app", "Hugging Face", "huggingface", undefined],
    ]);
  });

  it("matches known pairs that share nothing but the app, and keeps look-alikes apart", () => {
    const rows = mergeEntries([OWN[2]!, entry("twitter", "app", "Twitter"), entry("gender_api", "app", "Gender API"), entry("genderapi_io", "app", "GenderAPI.io")]);
    expect(rows.map((row) => row.id)).toEqual(["x", "gender_api", "genderapi_io"]);
    expect(rows[0]!.app).toBe("twitter");
  });

  it("never folds a person's own MCP server into an app", () => {
    expect(mergeEntries([entry("notion", "app", "Notion"), entry("mcp:notion", "custom", "notion")])).toHaveLength(2);
  });
});
