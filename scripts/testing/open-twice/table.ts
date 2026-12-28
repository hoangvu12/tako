import { sameAsk, type Asked, type Opening, type Visit } from "./measure.ts";
import type { OutOfReach, Place } from "./places.ts";

export interface Movement { px: number; control: string; runs: number }
export interface Late { controls: string[]; words: number }
export interface Line {
  id: string;
  name: string;
  runs: number;
  asksEveryTimeBecause?: string;
  askedAgain: Array<{ address: string; runs: number; keepsAsking: boolean }>;
  movedFirst: Movement | null;
  movedSecond: Movement | null;
  ticking: string[];
  lateFirst: Late;
  lateSecond: Late;
  visits: Visit[];
}
export interface Failed { id: string; name: string; failed: string }

const askedFor = ({ ownAddressesStartWith }: Pick<Place, "ownAddressesStartWith">, { asked }: Pick<Opening, "asked">): Asked[] => asked.filter(({ address }) => ownAddressesStartWith.some((start) => address.startsWith(start)));

function movement({ moved, shifts }: Opening): { px: number; control: string } | null {
  const control = moved[0], shift = shifts.filter(({ inArea, px, isTicking }) => inArea && px > 0 && !isTicking).sort((a, b) => b.px - a.px)[0];
  if (control) return { px: control.px, control: control.control };
  return shift ? { px: shift.px, control: shift.what } : null;
}

function overRuns(openings: Opening[]): Movement | null {
  const found = openings.map(movement).filter((one) => one !== null).sort((a, b) => b.px - a.px);
  return found[0] ? { ...found[0], runs: found.length } : null;
}

const wordCount = (text: string) => text.split(" ").filter(Boolean).length;

const lateIn = (openings: Opening[]): Late => ({
  controls: [...new Set(openings.flatMap(({ appeared }) => appeared))],
  words: Math.max(0, ...openings.map(({ wordsBefore, wordsAfter }) => wordCount(wordsAfter) - wordCount(wordsBefore))),
});

export function lineOf(place: Place, visits: Visit[]): Line {
  const again = new Map<string, { runs: number; keepsAsking: boolean }>();
  for (const { second } of visits) for (const [address, one] of new Map(askedFor(place, second).map((asked) => [`${asked.method} ${asked.address}`, asked]))) {
    const known = again.get(address);
    again.set(address, { runs: (known?.runs ?? 0) + 1, keepsAsking: Boolean(known?.keepsAsking) || second.keptAsking.some((other) => sameAsk(one, other)) });
  }
  return {
    id: place.id, name: place.name, runs: visits.length,
    ...(place.asksEveryTimeBecause ? { asksEveryTimeBecause: place.asksEveryTimeBecause } : {}),
    askedAgain: [...again].map(([address, found]) => ({ address, ...found })),
    movedFirst: overRuns(visits.map(({ first }) => first)),
    movedSecond: overRuns(visits.map(({ second }) => second)),
    ticking: [...new Set(visits.flatMap(({ first, second }) => [...first.shifts, ...second.shifts]).filter(({ inArea, px, isTicking }) => inArea && px > 0 && isTicking).map(({ what, px }) => `${what}, ${px} px`))],
    lateFirst: lateIn(visits.map(({ first }) => first)),
    lateSecond: lateIn(visits.map(({ second }) => second)),
    visits,
  };
}

export const problemsOf = (line: Line): string[] => [
  ...(line.asksEveryTimeBecause ? [] : line.askedAgain).map(({ address, runs, keepsAsking }) => `${line.name}: the second opening ${keepsAsking ? "kept asking" : "asked"} ${address}${keepsAsking ? "" : " again"} (${runs} of ${line.runs} runs)`),
  ...([["first", line.movedFirst], ["second", line.movedSecond]] as const).flatMap(([which, moved]) => moved ? [`${line.name}: on the ${which} opening ${moved.control} moved ${moved.px} px (${moved.runs} of ${line.runs} runs)`] : []),
];

const cell = (text: string) => text.replaceAll("|", "\\|");
const often = (runs: number, of: number) => (runs === of ? "" : ` (sometimes: ${runs} of ${of} runs)`);
const lateCell = ({ controls, words }: Late) => cell([
  ...controls.length ? [`${controls.length} ${controls.length === 1 ? "control" : "controls"} (${controls[0]}${controls.length > 1 ? " and more" : ""})`] : [],
  ...words ? [`${words} ${words === 1 ? "word" : "words"}`] : [],
].join(", ") || "nothing");
const movedCell = (moved: Movement | null, of: number) => cell(moved ? `${moved.px} px, ${moved.control}${often(moved.runs, of)}` : "no");

export function tableOf(lines: readonly (Line | Failed)[], outOfReach: readonly OutOfReach[], { runs, slowMs }: { runs: number; slowMs: number }): string {
  return [
    `Each place was opened, left and opened again in ${runs} fresh page loads, with every reply of the server held back ${slowMs} ms.`,
    "",
    "| Place | Asked again on the second opening | Moved on the first opening | Moved on the second opening | Came late on the first opening | Came late on the second opening |",
    "|---|---|---|---|---|---|",
    ...lines.map((line) => "failed" in line
      ? `| ${cell(line.name)} | not measured: ${cell(line.failed)} | | | | |`
      : `| ${cell(line.name)} | ${cell(line.askedAgain.map(({ address, runs, keepsAsking }) => `${address}${keepsAsking ? " (keeps asking)" : ""}${often(runs, line.runs)}`).join("<br>") || "nothing")}${line.asksEveryTimeBecause ? `<br>on purpose: ${cell(line.asksEveryTimeBecause)}` : ""}${line.ticking.length ? `<br>not counted as moved, a number that ticks: ${cell(line.ticking.join("; "))}` : ""} | ${movedCell(line.movedFirst, line.runs)} | ${movedCell(line.movedSecond, line.runs)} | ${lateCell(line.lateFirst)} | ${lateCell(line.lateSecond)} |`),
    ...outOfReach.map(({ name, why }) => `| ${cell(name)} | out of the fixture's reach: ${cell(why)} | | | | |`),
    "",
  ].join("\n");
}
