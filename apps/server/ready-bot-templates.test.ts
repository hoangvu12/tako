import { expect, it } from "vite-plus/test";

import type { ReadyBot } from "../web/src/lib/ready-bots.ts";
import { templateRoutineHints } from "./ready-bot-templates.ts";

it("names the days a suggested automation runs on", () => {
  const routine = (name: string, weekdays: number[]) => ({ name, prompt: "Do it.", schedule: { type: "daily" as const, time: "09:00", weekdays }, enabled: false });
  expect(templateRoutineHints({ routines: [routine("Weekly plan", [1]), routine("News", [0, 1, 2, 3, 4, 5, 6])] } as unknown as ReadyBot))
    .toEqual(["Weekly plan (on Monday at 09:00): Do it.", "News (every day at 09:00): Do it."]);
});
