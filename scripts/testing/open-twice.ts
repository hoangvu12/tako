#!/usr/bin/env -S node --experimental-strip-types
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { OUT_OF_REACH, PLACES } from "./open-twice/places.ts";
import { openEachTwice } from "./open-twice/run.ts";
import { tableOf } from "./open-twice/table.ts";

const { values } = parseArgs({ options: {
  only: { type: "string" },
  runs: { type: "string", default: "5" },
  slow: { type: "string", default: "1000" },
  dist: { type: "string" },
  out: { type: "string", default: ".tako-scratch/open-twice" },
  shots: { type: "boolean", default: false },
} });
const only = values.only?.split(",");
const unknown = only?.filter((id) => !PLACES.some((place) => place.id === id)) ?? [];
if (unknown.length) throw new Error(`no place is called ${unknown.join(" or ")}; the places: ${PLACES.map(({ id }) => id).join(", ")}`);

const out = resolve(values.out);
const [runs, slowMs] = [Number(values.runs), Number(values.slow)];
const lines = await openEachTwice(PLACES.filter(({ id }) => !only || only.includes(id)), {
  runs, slowMs, log: (line) => console.error(line),
  ...(values.dist ? { dist: resolve(values.dist) } : {}), ...(values.shots ? { shots: join(out, "shots") } : {}),
});
const table = tableOf(lines, only ? [] : OUT_OF_REACH, { runs, slowMs });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "table.md"), table);
writeFileSync(join(out, "table.json"), `${JSON.stringify({ runs, slowMs, lines, outOfReach: OUT_OF_REACH }, null, 1)}\n`);
console.log(table);
if (lines.some((line) => "failed" in line)) process.exitCode = 1;
