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
  reads(): Promise<ReadSession | null>;
  runs(): ReadonlyArray<RunFailure & { id: string; finishedAt?: number }>;
  log(line: string): void;
}

async function tryRead(session: ReadSession, app: ReadApp): Promise<"ok" | "failed" | "home-offline"> {
  const from = Date.now();
  try {
    await (app === "gmail" ? session.newMail({ since: from, seen: new Set(), limit: 0 }) : session.events(from, from + 60_000));
    return "ok";
  } catch (error) {
    return error instanceof SourceError && error.why === "home-offline" ? "home-offline" : "failed";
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
        const answers = await Promise.all(READ_APPS.filter(app => session.apps[app] === "ready" || session.apps[app] === "failed")
          .map(async app => [app, session.apps[app] === "failed" ? "failed" : await tryRead(session, app)] as const));
        return Object.fromEntries(answers.filter(([, answer]) => answer !== "home-offline").map(([app, answer]) => [app, answer === "ok"]));
      },
    },
    runs: (since): FinishedRun[] => deps.runs()
      .filter(r => (r.status === "completed" || r.status === "failed") && (r.finishedAt ?? 0) >= since)
      .map(r => ({ id: r.id, ok: r.status === "completed", at: r.finishedAt!, ...(r.status === "failed" && computerUnreachable(r.error) ? { infra: true as const } : r.status === "failed" && taskFailure(r) ? { task: true as const } : {}) }))
      .sort((a, b) => a.at - b.at),
  });
}
