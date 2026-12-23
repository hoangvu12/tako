import { describe, expect, it } from "vite-plus/test";
import {
  audienceIncludes, audienceMember, baseBotId, isLayerId, layerAudience, layerId, mayRead, memberAudience, parseAudience,
  threadAudienceFrom, writesInto, type Audience,
} from "./audience.ts";

const ADA = "p_adaadaadaadaadaadaada1", BEN = "p_benbenbenbenbenbenben1";

describe("the read rule", () => {
  const cases: Array<[Audience, Audience, boolean]> = [
    ["team", "team", true], ["team", memberAudience(ADA), true],
    [memberAudience(ADA), memberAudience(ADA), true], [memberAudience(ADA), memberAudience(BEN), false], [memberAudience(ADA), "team", false],
  ];
  it.each(cases)("a turn for %s may read %s: %s", (input, turn, allowed) => {
    expect(mayRead(input, turn)).toBe(allowed);
  });
  it("writes only into its own audience", () => {
    for (const turn of ["team", memberAudience(ADA)] as Audience[]) expect(writesInto(turn)).toBe(turn);
  });
});

describe("who an audience includes", () => {
  it("the team's: everyone; a member's: that member only", () => {
    expect(audienceIncludes("team", null)).toBe(true);
    expect(audienceIncludes(memberAudience(ADA), ADA)).toBe(true);
    expect(audienceIncludes(memberAudience(ADA), BEN)).toBe(false);
    expect(audienceIncludes(memberAudience(ADA), null)).toBe(false);
  });
});

describe("a conversation's audience", () => {
  const markers = new Set(["p_nobodynobodynobodynob1", "p_outsideoutsideoutside1"]);
  it("is the person's for a conversation they opened, and the team's for the main chat, nobody's or a marker's", () => {
    expect(threadAudienceFrom({ starter: ADA, markers })).toBe(`member:${ADA}`);
    expect(threadAudienceFrom({ starter: undefined, markers })).toBe("team");
    expect(threadAudienceFrom({ starter: "p_nobodynobodynobodynob1", markers })).toBe("team");
    expect(threadAudienceFrom({ starter: "p_outsideoutsideoutside1", markers })).toBe("team");
    expect(threadAudienceFrom({ starter: "not a key!", markers })).toBe("team");
  });
});

describe("memory layers", () => {
  it("the team's layer is the bot's own folder; a member's is a sibling folder that names the bot", () => {
    expect(layerId("scout", "team")).toBe("scout");
    expect(layerId("scout", memberAudience(ADA))).toBe(`scout--member-${ADA}`);
    for (const id of ["scout", `scout--member-${ADA}`]) expect(baseBotId(id)).toBe("scout");
    expect(isLayerId("scout")).toBe(false);
    expect(layerAudience("scout")).toBe("team");
    expect(layerAudience(`scout--member-${ADA}`)).toBe(`member:${ADA}`);
    // A layer id is a valid bot-shaped id, so every memory reader and writer takes it unchanged.
    expect(`scout--member-${ADA}`).toMatch(/^[\w-]+$/);
  });
  it("parses and takes apart what it made", () => {
    expect(parseAudience("team")).toBe("team");
    expect(parseAudience(`member:${ADA}`)).toBe(`member:${ADA}`);
    expect(parseAudience("everyone")).toBeNull();
    expect(parseAudience(7)).toBeNull();
    expect(audienceMember(`member:${ADA}`)).toBe(ADA);
  });
});
