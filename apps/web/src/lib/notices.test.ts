import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { EMPTY_ONBOARDING, type OnboardingStatus } from "@/lib/onboarding";
import { BRING_NOTICE, dismissNotice, GROK_MOVE_NOTICE, launchNotice, markLaunchNotice, nextNotice, noticeSeen, NOTICES, ROUTINE_SLEEP_NOTICE, TWO_PLACES_NOTICE,
  WHATS_NEW_NOTICE, type NoticeFacts } from "./notices";

let storage: Map<string, string>, session: Map<string, string>;
beforeEach(() => {
  storage = new Map(); session = new Map();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());

const record = (hintsSeen: string[] = []): OnboardingStatus => ({ ...EMPTY_ONBOARDING, completedAt: "2026-09-01", version: 1, hintsSeen });
const facts = (values: Partial<NoticeFacts> = {}): NoticeFacts => Object.fromEntries(NOTICES.map(id => [id, values[id] ?? false])) as NoticeFacts;
const none = () => false;

it("queues account and workspace notices without upstream campaigns", () => {
  expect(NOTICES).toEqual([GROK_MOVE_NOTICE, WHATS_NEW_NOTICE, BRING_NOTICE, TWO_PLACES_NOTICE, ROUTINE_SLEEP_NOTICE]);
  expect(nextNotice(facts({ [TWO_PLACES_NOTICE]: true, [ROUTINE_SLEEP_NOTICE]: true }), none)).toBe(TWO_PLACES_NOTICE);
  expect(nextNotice(facts({ [ROUTINE_SLEEP_NOTICE]: true }), none)).toBe(ROUTINE_SLEEP_NOTICE);
  expect(nextNotice(facts(), none)).toBeNull();
});

it("waits for unknown state and skips notices already dismissed", () => {
  const due = { ...facts({ [ROUTINE_SLEEP_NOTICE]: true }), [TWO_PLACES_NOTICE]: null };
  expect(nextNotice(due, none)).toBeNull();
  expect(nextNotice(due, id => id === TWO_PLACES_NOTICE)).toBe(ROUTINE_SLEEP_NOTICE);
});

it("keeps the launch quiet after its first notice closes", () => {
  const due = facts({ [WHATS_NEW_NOTICE]: true, [ROUTINE_SLEEP_NOTICE]: true });
  expect(nextNotice(due, none)).toBe(WHATS_NEW_NOTICE);
  expect(nextNotice(due, id => id === WHATS_NEW_NOTICE, WHATS_NEW_NOTICE)).toBeNull();
});

it("keeps the first launch claim and ignores removed campaign ids", () => {
  expect(launchNotice()).toBeNull();
  session.set("dusk.launch.notice", "retired-credit-2026-11");
  expect(launchNotice()).toBeNull();
  markLaunchNotice(WHATS_NEW_NOTICE); markLaunchNotice(ROUTINE_SLEEP_NOTICE);
  expect(launchNotice()).toBe(WHATS_NEW_NOTICE);
  expect(session.get("dusk.launch.notice")).toBe(WHATS_NEW_NOTICE);
  session.clear();
  vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  markLaunchNotice(ROUTINE_SLEEP_NOTICE);
  expect(launchNotice()).toBe(ROUTINE_SLEEP_NOTICE);
});

it("a dismissal holds on this device at once and in the workspace record for good", () => {
  const seen = record(["tour.done"]);
  expect(dismissNotice(seen, ROUTINE_SLEEP_NOTICE)).toEqual({ onboarding: { hintsSeen: ["tour.done", ROUTINE_SLEEP_NOTICE] } });
  expect(storage.get(ROUTINE_SLEEP_NOTICE)).toBe("1");
  expect(noticeSeen(record(), ROUTINE_SLEEP_NOTICE)).toBe(true);
  storage.clear();
  expect(noticeSeen(record(), ROUTINE_SLEEP_NOTICE)).toBe(false);
  expect(noticeSeen(record([ROUTINE_SLEEP_NOTICE]), ROUTINE_SLEEP_NOTICE)).toBe(true);
  expect(dismissNotice(record([ROUTINE_SLEEP_NOTICE]), ROUTINE_SLEEP_NOTICE)).toBeNull();
});

it("browser storage that throws still leaves the workspace record in charge", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  expect(noticeSeen(record(), ROUTINE_SLEEP_NOTICE)).toBe(false);
  expect(noticeSeen(record([ROUTINE_SLEEP_NOTICE]), ROUTINE_SLEEP_NOTICE)).toBe(true);
  expect(dismissNotice(record(), ROUTINE_SLEEP_NOTICE)).toEqual({ onboarding: { hintsSeen: [ROUTINE_SLEEP_NOTICE] } });
});
