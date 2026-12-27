import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runLanes, uiLanes } from "../ui-lanes.ts";
import { buildPage, chromeToUse, openApp, type OpenedApp } from "./app.ts";
import type { Visit } from "./measure.ts";
import type { Place } from "./places.ts";
import { lineOf, type Failed, type Line } from "./table.ts";
import { openWorkspaceOnTwoComputers, type Workspace } from "./workspace.ts";

export interface RunOptions { runs: number; slowMs: number; dist?: string; shots?: string; log?: (line: string) => void }

export async function openEachTwice(places: readonly Place[], { runs, slowMs, dist, shots, log = () => {} }: RunOptions): Promise<Array<Line | Failed>> {
  if (!places.length) return [];
  const built = mkdtempSync(join(tmpdir(), "tako-open-twice-"));
  const apps: OpenedApp[] = [];
  let workspace: Workspace | undefined;
  try {
    if (!dist) { log("building the page"); await buildPage(built); }
    const chrome = await chromeToUse();
    workspace = await openWorkspaceOnTwoComputers(dist ?? built);
    const [shared, lanes] = [workspace, Math.min(uiLanes(), places.length)];
    const opened = await Promise.allSettled(Array.from({ length: lanes }, async () => { apps.push(await openApp({ workspace: shared, chrome, slowMs })); }));
    for (const one of opened) if (one.status === "rejected") throw one.reason;
    const results = new Map<string, Line | Failed>();
    await runLanes(places, apps, async ({ measure, reload }, place) => {
      const visits: Visit[] = [];
      try {
        for (let run = 0; run < runs; run++) {
          await reload();
          visits.push(await measure.visit(place, shots && run === 0 ? join(shots, place.id) : undefined));
        }
        results.set(place.id, lineOf(place, visits));
        log(`${place.id}: measured`);
      } catch (error) {
        const failed = error instanceof Error ? error.message : String(error);
        results.set(place.id, { id: place.id, name: place.name, failed });
        log(`${place.id}: ${failed}`);
      }
    });
    return places.map(({ id }) => results.get(id)!);
  } finally {
    await Promise.all(apps.map((app) => app.close()));
    await workspace?.close();
    rmSync(built, { recursive: true, force: true });
  }
}
