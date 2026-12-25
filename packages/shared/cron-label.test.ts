import { describe, expect, it } from "vite-plus/test";

import { cronCadence } from "./cron-label.ts";

describe("a cron read as a plain repeat", () => {
  it.each([
    ["* * * * *", 1], ["*/5 * * * *", 5], ["0/30 * * * *", 30], ["15 * * * *", 60], ["0 */6 * * *", 360], ["0 */12 * * 1-5", 720],
  ])("%s repeats every %i minutes", (expression, everyMinutes) => {
    expect(cronCadence(expression)).toMatchObject({ everyMinutes });
  });

  it.each(["*/45 * * * *", "*/7 * * * *", "0 */5 * * *", "0 */23 * * *", "*/0 * * * *"])("%s has no even repeat to name", (expression) => {
    expect(cronCadence(expression)).toBeNull();
  });
});
