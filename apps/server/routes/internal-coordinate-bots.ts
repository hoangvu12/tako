import { z } from "zod";

import { ALL_DELIVERED, waitForHelpers } from "../coordinate-wait.ts";
import type { Coordinator } from "../coordinator.ts";
import type { BotJobs, JobAnswer, JobTurn } from "../host/bot-jobs.ts";
import { fitsOnOneLine } from "../../../packages/shared/bot-profile.ts";
import { PEER_MESSAGE_MAX } from "../peer-brief.ts";
import { outputSchemaProblem } from "../runtime/output-check.ts";
import type { Assignment } from "../runtime/types.ts";
import { PASS, type RouteHandler } from "./table.ts";

const call = z.object({
  botIds: z.array(z.string().min(1).max(128)).max(4).default([]),
  message: z.string().trim().min(1).max(PEER_MESSAGE_MAX),
  title: z.string().trim().min(1).max(80).refine(fitsOnOneLine).optional(),
  job: z.string().trim().min(1).max(128).optional(),
  files: z.array(z.string().trim().min(1)).max(10).default([]),
  reply: z.enum(["resume", "none"]).default("resume"),
  consult: z.boolean().default(false),
  inMyFolder: z.boolean().optional(),
  isolation: z.enum(["shared", "worktree"]).default("shared"),
  doneWhen: z.string().trim().max(1_000).transform((value) => value || undefined).optional(),
  expecting: z.boolean().optional(),
  mode: z.enum(["async", "wait"]).default("async"),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
});

export interface CoordinateBotsRouteDeps {
  turn: JobTurn;
  jobs: Pick<BotJobs, "send">;
  coordinator: Pick<Coordinator, "status" | "deliveredInTurn">;
  readBody(): Promise<unknown>;
  settled(named: readonly string[], status: number): void;
  /** The names of the bots among these that can run nothing. */
  withoutComputer(botIds: readonly string[]): string[];
  row(assignment: Assignment): unknown;
}

export function createCoordinateBotsRoute(deps: CoordinateBotsRouteDeps): RouteHandler {
  const { turn, coordinator } = deps;

  async function sent(body: unknown): Promise<JobAnswer> {
    const parsed = call.safeParse(body);
    if (!parsed.success) return { status: 400, body: { error: `Give up to 4 bot_ids, or a job, and a message of 1-${PEER_MESSAGE_MAX} characters; title is one line of at most 80 characters, files at most 10 full paths, reply is resume or none, consult is a boolean, done_when at most 1000 characters, mode is async or wait.` } };
    const { mode, outputSchema, ...rest } = parsed.data;
    const unusable = outputSchema && outputSchemaProblem(outputSchema);
    if (unusable) return { status: 400, body: { error: unusable } };
    if (mode === "wait" && rest.reply === "none") return { status: 400, body: { error: "mode wait waits for a result, and reply none sends nothing back: leave one of them out" } };
    const answer = await deps.jobs.send(turn, { ...rest, ...(outputSchema ? { outputSchema } : {}) });
    deps.settled(rest.botIds, answer.status);
    if (answer.status >= 300) return answer;
    const receipts = (answer.body.receipts ?? []).filter((receipt) => receipt.outcome !== "failed");
    const idle = rest.consult || rest.job ? [] : deps.withoutComputer(receipts.map((receipt) => receipt.botId));
    if (idle.length) answer.body.note = `${idle.join(", ")} cannot run code, tests or commands (no computer): if this work needs running, do that part yourself or with a bot that can, and never say it was run or tested.`;
    const ids = mode === "wait" ? receipts.flatMap((receipt) => receipt.requestId ?? []) : [];
    if (!ids.length) return answer;
    const waited = await waitForHelpers(ids, (id) => { turn.assertActive(); return coordinator.status(id)?.assignment; });
    if (waited.finished) {
      coordinator.deliveredInTurn(ids);
      answer.body.message = ALL_DELIVERED;
      delete answer.body.next;
    }
    Object.assign(answer.body, { results: waited.rows.map(deps.row), waitTimedOut: waited.timedOut });
    return answer;
  }

  return async ({ res, path, method, json }) => {
    if (method !== "POST" || path !== "/api/internal/coordinate-bots") return PASS;
    const { status, body } = await sent(await deps.readBody());
    return json(res, status, body);
  };
}
