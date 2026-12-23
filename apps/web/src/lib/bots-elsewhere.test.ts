import { describe, expect, it } from "vite-plus/test";
import { beforeEach, vi } from "vite-plus/test";
import { choosePlacesHere, dismissKey, elsewhereCovered, macEmptyFrom, parseBotCounts, elsewhereScreen, emptyHere, parseElsewhereView } from "./bots-elsewhere";

const VPS = { id: "srv", name: "my-vps", why: "moved" as const };
const OFFICE = { id: "office", name: "Office", why: "server" as const };

const memoryStorage = () => { const kept = new Map<string, string>(); return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, String(value)); }, removeItem: (key: string) => { kept.delete(key); }, clear: () => kept.clear() }; };

describe("bots elsewhere", () => {
  beforeEach(() => { vi.stubGlobal("localStorage", memoryStorage()); });

  it("offers the places only until the person has picked where to open once", () => {
    const view = { places: [VPS] };
    expect(elsewhereScreen({ view, empty: true, dismissed: [] })?.place).toEqual(VPS);
    expect(elsewhereScreen({ view: { ...view, chosen: true }, empty: true, dismissed: [] })).toBeNull();
    choosePlacesHere();
    expect(elsewhereScreen({ view, empty: true, dismissed: [] })).toBeNull();
  });

  it("an empty page by choice names where the bots are, for its empty state", () => {
    const view = { places: [VPS, OFFICE], chosen: true };
    expect(macEmptyFrom({ view, empty: true, screen: null })).toEqual(VPS);
    expect(macEmptyFrom({ view, empty: false, screen: null })).toBeNull();
    expect(macEmptyFrom({ view, empty: true, screen: { place: VPS, others: [] } })).toBeNull();
    expect(macEmptyFrom({ view: { places: [] }, empty: true, screen: null })).toBeNull();
  });

  it("counts only the person's own bots: Dusk and bots off the sidebar leave a place empty", () => {
    expect(emptyHere([])).toBe(true);
    expect(emptyHere([{ defaultBot: { person: "" } }, { hidden: true }])).toBe(true);
    expect(emptyHere([{ defaultBot: { person: "" } }, {}])).toBe(false);
  });

  it("an empty page with bots elsewhere names the likeliest place, never a blank first run", () => {
    const view = { places: [VPS, OFFICE] };
    expect(elsewhereScreen({ view, empty: true, dismissed: [] })).toEqual({ place: VPS, others: [OFFICE] });
    expect(elsewhereScreen({ view, empty: false, dismissed: [] })).toBeNull();
    expect(elsewhereScreen({ view: null, empty: true, dismissed: [] })).toBeNull();
    expect(elsewhereScreen({ view: { places: [] }, empty: true, dismissed: [] })).toBeNull();
  });

  it("stays away from a place the person set aside, and still offers another", () => {
    const bots = elsewhereScreen({ view: { places: [VPS] }, empty: true, dismissed: [] })!;
    expect(elsewhereScreen({ view: { places: [VPS] }, empty: true, dismissed: [dismissKey(bots)] })).toBeNull();
    expect(elsewhereScreen({ view: { places: [OFFICE] }, empty: true, dismissed: [dismissKey(bots)] })?.place).toEqual(OFFICE);
  });

  it("takes only well-formed places from main", () => {
    expect(parseElsewhereView({ places: [VPS, { id: 1 }, { id: "x", name: " ", why: "server" }, { id: "y", name: "Y", why: "moon" }] }))
      .toEqual({ places: [VPS], chosen: false });
    expect(parseElsewhereView(null)).toEqual({ places: [], chosen: false });
    expect(parseElsewhereView({ places: [], chosen: true }).chosen).toBe(true);
  });

  it("steps aside for the sheets its ways out open, so adding a place shows its setup rather than this screen", () => {
    const none = { settings: false };
    expect(elsewhereCovered(none)).toBe(false);
    expect(elsewhereCovered({ ...none, settings: true })).toBe(true);
    expect(elsewhereCovered({ ...none, placeSetup: true })).toBe(true);
  });

  it("keeps only whole bot counts from main", () => {
    expect(parseBotCounts({ a: 3, b: 0, c: -1, d: 1.5, e: "2" })).toEqual({ a: 3, b: 0 });
    expect(parseBotCounts(null)).toEqual({});
  });
});

describe("the places chooser on an empty computer", () => {
  const SERVER = { id: "c1", name: "Office", why: "server" as const };
  const view = { places: [SERVER] };
  it("waits for main's bot counts, and shows nothing to pick when no place holds bots", () => {
    expect(elsewhereScreen({ view, empty: true, dismissed: [], counts: null }), "still asking").toBeNull();
    expect(elsewhereScreen({ view, empty: true, dismissed: [], counts: { c1: 0 } }), "a server just set up").toBeNull();
    expect(macEmptyFrom({ view, empty: true, screen: null, counts: { c1: 0 } })).toBeNull();
  });
  it("still shows for someone whose bots live elsewhere, or whose place couldn't say", () => {
    expect(elsewhereScreen({ view, empty: true, dismissed: [], counts: { c1: 2 } })?.place).toEqual(SERVER);
    expect(elsewhereScreen({ view, empty: true, dismissed: [], counts: {} })?.place, "asleep or unreachable").toEqual(SERVER);
    expect(elsewhereScreen({ view, empty: true, dismissed: [] })?.place, "an app that can't count").toEqual(SERVER);
  });
});
