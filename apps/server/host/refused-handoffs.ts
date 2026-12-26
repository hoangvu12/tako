import { namesTeammate, unreachableTeammate, type RosterMember } from "../peer-roster.ts";
import { serverLine } from "../server-lines.ts";

type Refused = { target: RosterMember; from: RosterMember };

export interface RefusedHandoffDeps {
  bots(): readonly RosterMember[];
  runOf(threadId: string): object | undefined;
  language(threadId: string): string | undefined;
}

export function createRefusedHandoffs(deps: RefusedHandoffDeps) {
  const refused = new Map<string, Map<string, Refused>>();

  function words(threadId: string, seen: readonly Refused[]): string {
    return serverLine(deps.language(threadId), "server.runs.handoffNotListed", { bot: seen[0]!.from.name, target: seen.map(({ target }) => target.name).join(", ") });
  }

  return {
    settled(threadId: string, from: RosterMember, named: readonly string[], status: number): void {
      if (!deps.runOf(threadId)) return;
      const seen = refused.get(threadId) ?? new Map<string, Refused>();
      for (const raw of named) {
        const target = status >= 400 ? unreachableTeammate(deps.bots(), from, raw) : null;
        if (target) seen.set(target.id, { target, from });
        if (status < 400) for (const [id, was] of seen) if (namesTeammate(was.target, raw)) seen.delete(id);
      }
      if (seen.size) refused.set(threadId, seen);
      else refused.delete(threadId);
    },
    take(threadId: string): string | null {
      const seen = [...refused.get(threadId)?.values() ?? []];
      if (!seen.length) return null;
      refused.delete(threadId);
      return words(threadId, seen);
    },
  };
}
