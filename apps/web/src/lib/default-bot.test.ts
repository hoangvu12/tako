import { describe, expect, it } from "vite-plus/test";

import { chiefFor, chiefStepFits, createChiefPatch, INTRO_CHIPS, introAsks, introAsksOffered, introChips, myDefaultBot } from "./default-bot";
import { partitionSidebarBots } from "./sidebar-layout";
import type { DefaultBotFields } from "../../../../packages/shared/default-bot";

const bot = (id: string, fields: DefaultBotFields = {}): DefaultBotFields & { id: string } => ({ id, ...fields });

describe("Tako in the sidebar", () => {
  it("is found by its mark, and left out of the list while its Show switch is off", () => {
    const bots = [bot("writer"), bot("milo", { defaultBot: {} })];
    expect(myDefaultBot(bots)?.id).toBe("milo");
    expect(myDefaultBot([bot("writer")])).toBeUndefined();
    expect(partitionSidebarBots([bots[0]!, bot("milo", { defaultBot: {}, sidebarHidden: true })], {}).unsectionedBots.map((entry) => entry.id)).toEqual(["writer"]);
  });
});

describe("Tako's identity is its mark, never its name", () => {
  it("keeps finding a renamed Tako for the Settings switch and the sidebar, and keeps it out of the list while its welcome is open", () => {
    const bots = [bot("writer"), { ...bot("milo", { defaultBot: {} }), name: "Jarvis" }];
    expect(myDefaultBot(bots)?.id).toBe("milo");
    expect(partitionSidebarBots(bots, {}).unsectionedBots.map((entry) => entry.id)).toEqual(["writer", "milo"]);
    expect(partitionSidebarBots(bots, { welcoming: "milo" }).unsectionedBots.map((entry) => entry.id)).toEqual(["writer"]);
  });
});

describe("what Tako offers to set up", () => {
  const fresh = { aiReady: false, ownBots: 0, phoneApp: true };

  it("never offers the phone while the phone app is hidden", () => {
    expect(introChips({ ...fresh, phoneApp: false })).toEqual(["ai", "apps"]);
  });

  it("chips for only what its look around found missing, in order: AI, apps, the import, phone, and never Cloud", () => {
    expect(introChips(fresh)).toEqual(["ai", "apps", "phone"]);
    expect(introChips({ ...fresh, aiReady: true, importFound: true })).toEqual(["apps", "import", "phone"]);
    expect(introChips({ ...fresh, aiReady: true, appsConnected: true, phoneApp: false })).toEqual([]);
    expect(INTRO_CHIPS).toBe(3);
  });

  it("offers three first jobs, the inbox and calendar ones fitted to whether those are connected", () => {
    expect(introAsks([])).toEqual(["week", "price", "research"]);
    expect(introAsks(["gmail"])).toEqual(["inboxSummary", "week", "price"]);
    expect(introAsks(["googlecalendar", "github"])).toEqual(["today", "week", "price"]);
    expect(introAsks(["outlook"])).toEqual(["inboxSummary", "today", "week"]);
  });

  it("offers the first jobs on OpenCode's free backup too, never with no AI", () => {
    expect(introAsksOffered("own")).toBe(true);
    expect(introAsksOffered("backup")).toBe(true);
    expect(introAsksOffered("none")).toBe(false);
  });

  it("never offers a bot (the sidebar's + adds one), nor nags a person who is set up", () => {
    expect(introChips(fresh)).not.toContain("bots");
    expect(introChips({ ...fresh, aiReady: true, ownBots: 3, importFound: true })).toEqual([]);
    expect(introChips({ ...fresh, ownBots: 3 })).toEqual(["ai"]);
  });
});

describe("the first run's Chief step", () => {
  const milo = { id: "milo", defaultBot: {}, chiefOfStaff: true };

  it("shows for a Tako not yet introduced, where it is the Chief or there is none", () => {
    expect(chiefStepFits([milo], milo)).toBe(true);
    expect(chiefStepFits([{ ...milo, chiefOfStaff: false }], { ...milo, chiefOfStaff: false })).toBe(true);
  });

  it("is skipped where another bot is the Chief, once Tako has met the person, and with no Tako", () => {
    const other = { ...milo, chiefOfStaff: false };
    expect(chiefStepFits([other, { id: "research", chiefOfStaff: true }], other)).toBe(false);
    expect(chiefStepFits([{ ...milo, welcomed: true }], { ...milo, welcomed: true })).toBe(false);
    expect(chiefStepFits([{ id: "research" }], undefined)).toBe(false);
  });

  it("counts a Chief in any sidebar section", () => {
    const other = { ...milo, chiefOfStaff: false };
    expect(chiefStepFits([other, { id: "sales", chiefOfStaff: true, section: "Sales" }], other)).toBe(false);
  });
});

describe("who becomes the Chief of Staff on the first run", () => {
  type Candidate = { id: string; defaultBot?: Record<string, never>; chiefOfStaff?: boolean; section?: string; hidden?: boolean };
  const milo: Candidate = { id: "milo", defaultBot: {}, chiefOfStaff: true };
  const research: Candidate = { id: "research" };

  it("finds the workspace's one Chief in any sidebar section, never a hidden one", () => {
    expect(chiefFor([milo, research])?.id).toBe("milo");
    expect(chiefFor([{ ...milo, chiefOfStaff: false }, { ...research, chiefOfStaff: true }])?.id).toBe("research");
    expect(chiefFor([{ ...milo, chiefOfStaff: false }, { id: "sales", section: "Sales", chiefOfStaff: true }])?.id).toBe("sales");
    expect(chiefFor([{ ...milo, chiefOfStaff: false }, { id: "old", chiefOfStaff: true, hidden: true }])).toBeUndefined();
  });

  it("Create makes Tako the Chief only where there is none, and never takes the role from a Chief someone has", () => {
    expect(createChiefPatch({ defaultBot: {} }, undefined)).toEqual({ welcomed: true, chiefOfStaff: true });
    expect(createChiefPatch({ defaultBot: {} }, milo)).toEqual({ welcomed: true });
    expect(createChiefPatch({ defaultBot: {}, sidebarHidden: true }, milo), "back in the sidebar").toEqual({ welcomed: true, sidebarHidden: false });
  });
});
