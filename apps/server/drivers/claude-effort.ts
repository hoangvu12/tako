import type { Writable } from "node:stream";
import { randomUUID } from "node:crypto";

import { versionAtLeast } from "./acp/version-probe.ts";
import { CLAUDE_EFFORT_CONTROL_FLOOR, type ClaudeCliVersion } from "./claude-cli-version.ts";

export function claudeEffortByControl(checked: boolean, version: ClaudeCliVersion | null): boolean {
  return checked && version !== null && versionAtLeast(version, CLAUDE_EFFORT_CONTROL_FLOOR);
}

export interface ClaudeTurnFlags { effortLevel: string | null; fastMode: true | null }

export const claudeTurnFlags = (turn: { effort?: string; fastMode?: boolean }): ClaudeTurnFlags =>
  ({ effortLevel: turn.effort ?? null, fastMode: turn.fastMode ? true : null });

/** Resolves false when stdin is gone. */
export function applyClaudeTurnFlags(session: { child: { stdin: Writable }; flags?: ClaudeTurnFlags }, wanted: ClaudeTurnFlags,
  logged: (frame: unknown) => void): Promise<boolean> {
  const { stdin } = session.child;
  if (!session.flags || (session.flags.effortLevel === wanted.effortLevel && session.flags.fastMode === wanted.fastMode)) return Promise.resolve(true);
  if (!stdin.writable || stdin.destroyed) return Promise.resolve(false);
  const frame = { type: "control_request", request_id: `turn-flags-${randomUUID()}`, request: { subtype: "apply_flag_settings", settings: wanted } };
  return new Promise((resolve) => {
    try {
      stdin.write(`${JSON.stringify(frame)}\n`, (error) => {
        if (error) return resolve(false);
        session.flags = wanted;
        logged(frame);
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}
