import { describe, expect, it } from "vite-plus/test";

import { routineUsageReport } from "./routine-usage-report.ts";

const period = (runs: number, usd: number, tokens = 100, unpricedTokens = usd > 0 ? 0 : tokens) => ({ runs, usd, tokens, unpricedTokens });

describe("what is using my usage", () => {
  it("ranks a bot's automations by 30-day use, folds a routine's address into it, and leaves other bots out", () => {
    const report = routineUsageReport({
      rows: [
        { routineId: "r1", botId: "b1", name: "Poller", week: period(90, 3), month: period(300, 9) },
        { routineId: "hook-r1", botId: "b1", name: "Poller", week: period(2, 0.5), month: period(2, 0.5) },
        { routineId: "r2", botId: "b1", name: "Brief", week: period(7, 1), month: period(30, 4) },
        { routineId: "x", botId: "other", name: "Secret", week: period(1, 50), month: period(1, 50) },
      ],
      bots: new Map([["b1", "Scout"]]),
      automations: [{ id: "r1", name: "Poller", kind: "schedule", everyMinutes: 15 }, { id: "r2", name: "Brief", kind: "schedule" }],
      runsRoutine: new Map([["hook-r1", "r1"]]),
    });
    expect(report.basis).toBe("usd");
    expect(report.automations).toEqual([
      { trigger_id: "r1", bot: "Scout", name: "Poller", kind: "schedule", runsEveryMinutes: 15, last7Days: { runs: 92, usd: 3.5 }, last30Days: { runs: 302, usd: 9.5 } },
      { trigger_id: "r2", bot: "Scout", name: "Brief", kind: "schedule", last7Days: { runs: 7, usd: 1 }, last30Days: { runs: 30, usd: 4 } },
    ]);
  });

  it("ranks by tokens when one automation runs on a model without a price, and keeps the costs it knows", () => {
    const report = routineUsageReport({
      rows: [
        { routineId: "r1", botId: "b1", name: "Priced", week: period(1, 1, 200), month: period(4, 2, 800) },
        { routineId: "r2", botId: "b1", name: "Unpriced", week: period(9, 0, 5_000), month: period(30, 0, 90_000) },
      ],
      bots: new Map([["b1", "Scout"]]), automations: [], runsRoutine: new Map(),
    });
    expect(report.basis).toBe("tokens");
    expect(report.automations.map(({ name, last30Days }) => [name, last30Days])).toEqual([
      ["Unpriced", { runs: 30, tokens: 90_000 }],
      ["Priced", { runs: 4, usd: 2, tokens: 800 }],
    ]);
  });

  it("does not pass an automation's cost off as whole when its address ran on a model without a price", () => {
    const report = routineUsageReport({
      rows: [
        { routineId: "r1", botId: "b1", name: "Poller", week: period(1, 2, 300), month: period(3, 9, 800) },
        { routineId: "hook-r1", botId: "b1", name: "Poller", week: period(5, 0, 60_000), month: period(20, 0, 90_000) },
        { routineId: "r2", botId: "b1", name: "Brief", week: period(7, 3, 400), month: period(30, 12, 1_600) },
      ],
      bots: new Map([["b1", "Scout"]]), automations: [], runsRoutine: new Map([["hook-r1", "r1"]]),
    });
    expect(report.basis).toBe("tokens");
    expect(report.automations.map(({ name, last30Days }) => [name, last30Days])).toEqual([
      ["Poller", { runs: 23, usd: 9, tokens: 90_800, partlyPriced: true }],
      ["Brief", { runs: 30, usd: 12, tokens: 1_600 }],
    ]);
    expect(report.note).toContain("leaves out runs on a model without a price");
  });

  it("reads tokens when nothing has a price, and says when no automation used anything", () => {
    const tokens = routineUsageReport({
      rows: [{ routineId: "r1", botId: "b1", name: "Gone", week: period(1, 0, 500), month: period(1, 0, 500) }],
      bots: new Map([["b1", "Scout"]]), automations: [], runsRoutine: new Map(),
    });
    expect(tokens.automations[0]).toMatchObject({ trigger_id: null, kind: "deleted", last30Days: { runs: 1, tokens: 500 } });
    expect(routineUsageReport({ rows: [], bots: new Map(), automations: [], runsRoutine: new Map() }).note).toMatch(/from chats/);
  });
});
