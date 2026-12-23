// The server's update state (apps/server/update-state.ts) with its self-test wired to this server: its store reads, a page in
// the bot's browser when it has one, and one cheap read per connected Google app (mail and events of the next minute).
// Runs are the routines' finished runs.
import { READ_APPS, SourceError, type ReadApp, type ReadSession } from "../connected-reads.ts";
import { createUpdateState, type FinishedRun } from "../update-state.ts";
import { browserPageCheck } from "../update-selftest.ts";
import { COMPUTER_UNREACHABLE, isRawComputerTransportError } from "../../../packages/shared/computer-unreachable.ts";
import { taskFailure } from "../../../packages/shared/update-guard.ts";
import type { RunFailure } from "../../../packages/shared/usage-signals.ts";

const computerUnreachable = (error: string | undefined) => !!error && (error.includes(COMPUTER_UNREACHABLE) || isRawComputerTransportError(error));

export interface UpdateHostDeps {
  dataDir: string;
  version: string;
  health(): boolean;
  /** the bot's browser binary, or null when this install has none (or the built-in browser is off) */
  browser(): Promise<string | null>;
  /** the reads the proactive bot may make; null without such a bot */
  reads(): Promise<ReadSession | null>;
  runs(): ReadonlyArray<RunFailure & { id: string; finishedAt?: number }>;
  log(line: string): void;
}

/** Whether one read of the app went through; null when Home can't be reached, which says nothing about this version. */
async function canRead(session: ReadSession, app: ReadApp): Promise<boolean | null> {
  const from = Date.now();
  try {
    await (app === "gmail" ? session.newMail({ since: from, seen: new Set(), limit: 0 }) : session.events(from, from + 60_000));
    return true;
  } catch (error) {
    return error instanceof SourceError && error.why === "home-offline" ? null : false;
  }
}

export function createUpdateHost(deps: UpdateHostDeps) {
  return createUpdateState({
    dataDir: deps.dataDir, version: deps.version, log: deps.log,
    checks: {
      health: deps.health,
      browser: browserPageCheck(deps.browser, { args: process.getuid?.() === 0 ? ["--no-sandbox"] : [] }),
      async connectors() {
        const session = await deps.reads();
        if (!session) return {};
        const answers = await Promise.all(READ_APPS.filter(app => session.apps[app] === "ready").map(async app => [app, await canRead(session, app)] as const));
        return Object.fromEntries(answers.filter((answer): answer is [ReadApp, boolean] => answer[1] !== null));
      },
    },
    runs: (since): FinishedRun[] => deps.runs()
      .filter(r => (r.status === "completed" || r.status === "failed") && (r.finishedAt ?? 0) >= since)
      .map(r => ({ id: r.id, ok: r.status === "completed", at: r.finishedAt!, ...(r.status === "failed" && computerUnreachable(r.error) ? { infra: true as const } : r.status === "failed" && taskFailure(r) ? { task: true as const } : {}) }))
      .sort((a, b) => a.at - b.at),
  });
}
