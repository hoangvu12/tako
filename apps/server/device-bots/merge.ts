import type { BatteryReport, BatteryRow, DailyUsageReport, DailyUsageSeries } from "../../../packages/shared/spend.ts";
import type { BotFilesReport } from "../../../packages/shared/storage-api.ts";
import type { TraceList } from "../../../packages/shared/usage-trace.ts";
import type { AccountChoices } from "../connector-account-choice.ts";
import { DAILY_SERIES } from "../usage-daily.ts";
import type { UsageGroup, UsageSummary } from "../usage-ledger.ts";
import type { ManagedVpsInventory } from "../vps-computer.ts";
import { addTotals, emptyTotals } from "../usage-trace/build.ts";

export interface DeviceName { id: string; name: string }
export interface From<T> { device: DeviceName; answer: T; partFrom?: number }

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const orNull = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));

const together = (a: UsageGroup, b: UsageGroup): UsageGroup => ({
  ...a, turns: a.turns + b.turns, input: a.input + b.input, output: a.output + b.output, cachedInput: a.cachedInput + b.cachedInput, unpriced: a.unpriced + b.unpriced,
  costUsd: orNull(a.costUsd, b.costUsd), estimatedUsd: orNull(a.estimatedUsd, b.estimatedUsd), billableUsd: orNull(a.billableUsd, b.billableUsd),
});

export function mergeUsage<T extends UsageSummary & { groupBy: string }>(all: Array<From<T>>) {
  const groups = new Map<string, UsageGroup>();
  for (const group of all.flatMap(({ answer }) => answer.groups)) groups.set(group.key, groups.has(group.key) ? together(groups.get(group.key)!, group) : group);
  const byDay = all[0]!.answer.groupBy === "day";
  return {
    ...all[0]!.answer,
    groups: [...groups.values()].sort((a, b) => (byDay ? a.key.localeCompare(b.key) : (b.costUsd ?? -1) - (a.costUsd ?? -1) || b.input + b.output - (a.input + a.output))),
    total: all.map(({ answer }) => answer.total).reduce(together),
    devices: all.map(({ device, answer }) => ({ ...device, total: answer.total })),
  };
}

export function mergeBattery(all: Array<From<BatteryReport>>) {
  const totalUsd = sum(all.map(({ answer }) => answer.totalUsd));
  const totalTokens = sum(all.map(({ answer }) => answer.totalTokens));
  const basis = totalUsd > 0 ? "usd" as const : "tokens" as const;
  const total = basis === "usd" ? totalUsd : totalTokens;
  const rows = new Map<string, BatteryRow>();
  for (const row of all.flatMap(({ answer }) => answer.rows)) {
    const key = `${row.kind}:${row.id}`;
    const held = rows.get(key);
    rows.set(key, held ? { ...row, ...held, usd: held.usd + row.usd, tokens: held.tokens + row.tokens } : row);
  }
  return {
    ...all[0]!.answer, basis, totalUsd, totalTokens,
    rows: [...rows.values()].map((row) => ({ ...row, share: total > 0 ? (basis === "usd" ? row.usd : row.tokens) / total : 0 })).filter((row) => row.share > 0).sort((a, b) => b.share - a.share),
    devices: all.map(({ device, answer }) => ({ ...device, usd: answer.totalUsd, tokens: answer.totalTokens })),
  };
}

export function mergeDaily(all: Array<From<DailyUsageReport>>): DailyUsageReport {
  const { days } = all[0]!.answer;
  const basis = all.some(({ answer }) => answer.basis === "usd") ? "usd" : "tokens";
  const bots = new Map<string, DailyUsageSeries>();
  const rest: DailyUsageSeries[] = [];
  const onOwnDays = ({ answer }: From<DailyUsageReport>) => answer.series.map((one) => {
    const values = days.map((day) => one.values[answer.days.indexOf(day)] ?? 0);
    return { ...one, values, total: sum(values) };
  });
  const added = (a: DailyUsageSeries, b: DailyUsageSeries) => ({ ...a, values: a.values.map((value, index) => value + (b.values[index] ?? 0)), total: a.total + b.total });
  for (const series of all.flatMap((part) => (part.answer.basis === basis ? onOwnDays(part) : []))) {
    if (series.botId === null) rest.push(series);
    else bots.set(series.key, bots.has(series.key) ? added(bots.get(series.key)!, series) : series);
  }
  const ranked = [...bots.values()].sort((a, b) => b.total - a.total);
  const shown = ranked.length === DAILY_SERIES + 1 && !rest.length ? DAILY_SERIES + 1 : DAILY_SERIES;
  rest.push(...ranked.slice(shown));
  const series = ranked.slice(0, shown);
  if (rest.length) series.push({ ...rest.reduce(added), key: "other", botId: null, name: "", bots: sum(rest.map((one) => one.bots ?? 1)) });
  const totals = days.map((_, index) => sum(series.map((one) => one.values[index] ?? 0)));
  return { days, basis, total: sum(totals), totals, series };
}

export function mergeTraces(firstRootToPageEnd: Array<From<TraceList>>, { offset, limit }: { offset: number; limit: number }): TraceList {
  const totals = emptyTotals();
  for (const { answer } of firstRootToPageEnd) addTotals(totals, answer.totals);
  const roots = firstRootToPageEnd.flatMap(({ answer }) => answer.roots).sort((a, b) => b.startedAt - a.startedAt);
  const end = offset + limit;
  const { from, to } = firstRootToPageEnd[0]!.answer;
  return { from, to, totals, roots: roots.slice(offset, end), ...(roots.length > end || firstRootToPageEnd.some(({ answer, partFrom }) => answer.next !== undefined && partFrom === undefined) ? { next: end } : {}) };
}

export function mergeSearch(all: Array<From<{ hits: Array<{ messageId: string; at: number }> }>>, limit: number) {
  const hits = new Map(all.flatMap(({ answer }) => answer.hits).map((hit) => [hit.messageId, hit]));
  return { hits: [...hits.values()].sort((a, b) => b.at - a.at).slice(0, limit) };
}

export function mergeBotFiles([own, ...others]: Array<From<BotFilesReport>>) {
  return {
    ...own!.answer,
    bots: [own!, ...others].flatMap(({ device, answer, partFrom }) => answer.bots.map((bot) => ({ ...bot, device, ...(partFrom === undefined ? {} : { partFrom }) }))),
    measuring: [own!, ...others].some(({ answer, partFrom }) => answer.measuring && partFrom === undefined),
  };
}

type ShownDesktop = ManagedVpsInventory["instances"][number] & { device?: DeviceName };

export function mergeBotDesktops([own, ...others]: Array<From<ManagedVpsInventory>>): ManagedVpsInventory & { instances: ShownDesktop[] } {
  return {
    ...own!.answer,
    problem: own!.answer.problem ?? others.find(({ answer }) => answer.problem)?.answer.problem ?? null,
    instances: [...own!.answer.instances, ...others.flatMap(({ device, answer }) => answer.instances.map((desktop) => ({ ...desktop, device })))],
  };
}

export function mergeAccountChoices([own, ...others]: Array<From<AccountChoices>>, livesOn: (botId: string) => string): AccountChoices {
  const theirs = others.flatMap(({ device, answer }) => Object.entries(answer.bots).filter(([botId]) => livesOn(botId) === device.id));
  return { defaults: own!.answer.defaults, bots: Object.fromEntries([...Object.entries(own!.answer.bots).filter(([botId]) => livesOn(botId) === own!.device.id), ...theirs]) };
}

export function mergeCsv(all: Array<From<string>>): string {
  const files = all.map(({ device, answer }) => ({ device, header: answer.slice(0, answer.indexOf("\n") + 1), rows: answer.slice(answer.indexOf("\n") + 1) }));
  const odd = files.find(({ header }) => header !== files[0]!.header);
  if (odd) throw Object.assign(new Error(`${odd.device.name} prices its usage differently, so its rows can't go in one file. Export it there.`), { status: 409 });
  return files[0]!.header + files.map(({ rows }) => rows).join("");
}
