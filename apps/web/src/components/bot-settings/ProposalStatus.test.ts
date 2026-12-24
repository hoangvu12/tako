import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { StoreProvider, api, type Bot } from "@/state/store";
import { BotEditorContext } from "./BotEditorContext";

const fixture = vi.hoisted(() => ({ bots: [] as Bot[] }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, bots: fixture.bots }, dispatch: vi.fn() }) };
});
vi.mock("../DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { host: { homeDir: undefined } } }),
}));

const { ProposalStatus } = await import("./ProposalStatus");
const { PermissionsSection } = await import("./PermissionsSection");

const CHIEF_COPY = "Chief-proposable";
const OWNER_COPY = "Owner-only";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Scout",
    title: "Scout",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

function makeDerived(): ReturnType<typeof import("./useBotSettingsDerived").useBotSettingsDerived> {
  return {
    patch: vi.fn(),
    engine: undefined,
    approvalMode: "ask",
    trustedModesAvailable: false,
    canCoordinate: false,
    canUseConnectedApps: true,
    connectedAppsConfigured: true,
    connectedAppsEnabled: true,
    connectorGrantState: "full",
    browserSelectable: false,
    browserDisabledReason: "The built-in browser needs the dusk bot desktop app",
    sectionName: "General",
    currentChief: undefined,
    botRoutines: [],
    activeBotRoutines: 0,
    localSelectable: false,
    localDisabledReason: null,
    activeState: "idle",
    mascotMotion: null,
  } as ReturnType<typeof import("./useBotSettingsDerived").useBotSettingsDerived>;
}

function renderMarker(bot: Bot, kind: "chief" | "owner") {
  return renderToStaticMarkup(
    createElement(StoreProvider, null, createElement(ProposalStatus, { bot, kind })),
  );
}

describe("ProposalStatus", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
    fixture.bots = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows both markers when another bot is the section's Chief", () => {
    fixture.bots = [makeBot(), makeBot({ id: "chief-1", name: "Atlas", chiefOfStaff: true })];
    expect(renderMarker(makeBot(), "chief")).toContain(CHIEF_COPY);
    expect(renderMarker(makeBot(), "owner")).toContain(OWNER_COPY);
  });

  it("hides both markers when no Chief covers the section", () => {
    fixture.bots = [makeBot()];
    expect(renderMarker(makeBot(), "chief")).toBe("");
    expect(renderMarker(makeBot(), "owner")).toBe("");
  });

  it("shows markers when the Chief sits in another sidebar section", () => {
    fixture.bots = [
      makeBot({ section: "General" }),
      makeBot({ id: "chief-1", name: "Atlas", section: "Elsewhere", chiefOfStaff: true }),
    ];
    expect(renderMarker(makeBot({ section: "General" }), "chief")).toContain(CHIEF_COPY);
  });

  it("hides markers when the bot itself is the only Chief", () => {
    fixture.bots = [makeBot({ chiefOfStaff: true })];
    expect(renderMarker(makeBot(), "chief")).toBe("");
  });

  it("hides markers in the new-bot draft editor", () => {
    fixture.bots = [makeBot(), makeBot({ id: "chief-1", chiefOfStaff: true })];
    const markup = renderToStaticMarkup(createElement(
      BotEditorContext.Provider,
      { value: { request: api, draft: true } },
      createElement(ProposalStatus, { bot: makeBot(), kind: "chief" }),
    ));
    expect(markup).toBe("");
  });
});

describe("Edit Profile boundary markers in sections", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
    fixture.bots = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  it("marks the managed-teams group owner-only inside the Chief card", () => {
    fixture.bots = [makeBot({ chiefOfStaff: true }), makeBot({ id: "chief-1", chiefOfStaff: true })];
    const markup = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(PermissionsSection, { bot: makeBot({ chiefOfStaff: true }), derived: makeDerived() })),
    );
    expect(markup).toContain(CHIEF_COPY);
    expect(markup).toContain(OWNER_COPY);
  });

  it("shows no Permissions markers without a covering Chief", () => {
    fixture.bots = [makeBot({ chiefOfStaff: true })];
    const markup = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(PermissionsSection, { bot: makeBot({ chiefOfStaff: true }), derived: makeDerived() })),
    );
    expect(markup).not.toContain(CHIEF_COPY);
    expect(markup).not.toContain(OWNER_COPY);
  });
});
