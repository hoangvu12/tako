import { expect, it } from "vite-plus/test";

import en from "./en.json";

it("English copy says Organization and installation, not Organisation or workspace", () => {
  const offending = Object.entries(en)
    .filter(([, value]) => /organis/i.test(value) || /(?<!Slack )\bworkspaces?\b/i.test(value))
    .map(([key]) => key);
  expect(offending).toEqual([]);
});

it("English welcome flow copy has no em dashes", () => {
  const offending = Object.entries(en)
    .filter(([key, value]) => key.startsWith("onboarding.") && value.includes("—"))
    .map(([key]) => key);
  expect(offending).toEqual([]);
});
