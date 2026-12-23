import { describe, expect, it } from "vite-plus/test";
import {
  audienceIncludes, audienceMember, baseBotId, isLayerId, layerAudience, memberAudience, threadAudienceFrom,
} from "./audience.ts";

const ADA = "p_adaadaadaadaadaadaada1", BEN = "p_benbenbenbenbenbenben1";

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
  it("reads the bot and the audience out of a layer's id; a bot's own id is the team's layer", () => {
    for (const id of ["scout", `scout--member-${ADA}`]) expect(baseBotId(id)).toBe("scout");
    expect(isLayerId("scout")).toBe(false);
    expect(layerAudience("scout")).toBe("team");
    expect(layerAudience(`scout--member-${ADA}`)).toBe(`member:${ADA}`);
  });
  it("names the member of an audience", () => {
    expect(audienceMember(`member:${ADA}`)).toBe(ADA);
  });
});
