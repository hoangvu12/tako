import { expect, it } from "vite-plus/test";
import { partsFor, testsAround } from "./ready-tests.ts";

const ENGLISH = "apps/web/src/locales/en.json";
const PACKS_TEST = "apps/server/server-lines.test.ts";
const IMPORTS_ENGLISH = "apps/server/email/cards.test.ts";
const OPENS_ENGLISH = "apps/server/routes/helper-followup.test.ts";
const PAGE_TEST = "apps/web/src/lib/i18n.test.ts";
const PAGE_TEST_CLOSER_THROUGH_THE_SERVER = "apps/web/src/components/organisms/chat/FailedReplyCard.region.test.ts";
const TESTS = [IMPORTS_ENGLISH, OPENS_ENGLISH, PACKS_TEST, PAGE_TEST_CLOSER_THROUGH_THE_SERVER, PAGE_TEST];

const picked = (before: string, after: string, changed: string[] = [ENGLISH]) =>
  testsAround({ tests: TESTS, changed, together: [], weights: {}, before: () => before, after: () => after }).files;

const LINES = { "chat.turnStopped": "Stopped", "server.reports.sent": "Sent", "settings.theme.title": "Theme" };
const withLine = (line: Record<string, string>) => JSON.stringify({ ...LINES, ...line });

it("leaves out the server's tests for a word only a page shows, and keeps every test that reaches the language file another way", () => {
  expect(picked(withLine({}), withLine({ "chat.turnStopped": "Halted", "chat.madeUpWord": "New" }))).toEqual([IMPORTS_ENGLISH, OPENS_ENGLISH, PAGE_TEST_CLOSER_THROUGH_THE_SERVER, PAGE_TEST]);
});

it.each([
  ["a line of its own", { "server.reports.sent": "Delivered" }],
  ["a new line of its own", { "server.reports.madeUp": "New" }],
  ["the name of a setting it tells people", { "settings.theme.title": "Look" }],
])("runs the server's tests for %s", (_, line) => {
  expect(picked(withLine({}), withLine({ "chat.turnStopped": "Halted", ...line }))).toEqual(TESTS);
});

it("runs the server's tests when a line of the server is gone", () => {
  expect(picked(withLine({ "server.reports.madeUp": "Old" }), withLine({}))).toEqual(TESTS);
});

it("runs the server's tests when it cannot tell which lines changed", () => {
  expect(picked("{", withLine({}))).toEqual(TESTS);
  const notReadable = () => { throw new Error("no such commit"); };
  expect(testsAround({ tests: TESTS, changed: [ENGLISH], together: [], weights: {}, before: notReadable, after: () => withLine({}) }).files).toEqual(TESTS);
});

it.each(["apps/server/server-lines.ts", "apps/server/action-catalog/labels.ts", "packages/shared/app-places.ts"])("runs the server's tests when %s changed beside a page word", (file) => {
  expect(picked(withLine({}), withLine({ "chat.turnStopped": "Halted" }), [ENGLISH, file])).toEqual(TESTS);
});

it("counts the loading of every file, so many small files weigh as much as a few long ones", () => {
  const small = Array.from({ length: 1000 }, (_, i) => `small-${i}.test.ts`);
  expect(partsFor(small, {})).toEqual({ seconds: 2200, count: 2 });
  const long = { "a.test.ts": 900, "b.test.ts": 600, "c.test.ts": 300 };
  expect(partsFor(Object.keys(long), long)).toEqual({ seconds: 1803.6, count: 1 });
  expect(partsFor([], {})).toEqual({ seconds: 0, count: 0 });
});
