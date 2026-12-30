import { serverLine, type ServerLineKey } from "./server-lines.ts";

type ToldKind = "failed" | "stalled";
export type IncidentKind = ToldKind | "could-not-start" | "routine-failed";

export interface IncidentBot {
  id: string;
  name: string;
}

export interface Incident {
  kind: ToldKind;
  bot: IncidentBot;
  threadId: string;
  title?: string | null;
  detail: string;
}

export const INCIDENT_HARD_LIMIT = 5;
export const INCIDENT_WINDOW_MS = 60 * 60_000;

export interface IncidentCount {
  count: number;
  muted: boolean;
}

export class IncidentLedger {
  private readonly at = new Map<string, number[]>();
  private readonly options: { now?: () => number; windowMs?: number; hardLimit?: number };

  constructor(options: { now?: () => number; windowMs?: number; hardLimit?: number } = {}) {
    this.options = options;
  }

  note(threadId: string): IncidentCount {
    const now = this.options.now?.() ?? Date.now();
    const windowMs = this.options.windowMs ?? INCIDENT_WINDOW_MS;
    const recent = (this.at.get(threadId) ?? []).filter((time) => now - time < windowMs);
    recent.push(now);
    this.at.set(threadId, recent);
    const count = recent.length;
    return { count, muted: count > (this.options.hardLimit ?? INCIDENT_HARD_LIMIT) };
  }
}

const fold = (text: string, max: number): string => {
  const line = text.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

const CHIP: Record<ToldKind, readonly [plain: ServerLineKey, why: ServerLineKey]> = {
  failed: ["server.problem.failed", "server.problem.failedWhy"],
  stalled: ["server.problem.stalled", "server.problem.stalledWhy"],
};

export function incidentChip(incident: Incident, language?: string): string {
  const where = incident.title ? serverLine(language, "server.incidents.where.thread", { title: fold(incident.title, 60) })
    : serverLine(language, "server.incidents.where.main");
  const [plain, why] = CHIP[incident.kind];
  return incident.detail ? serverLine(language, why, { bot: incident.bot.name, where, detail: fold(incident.detail, 240) })
    : serverLine(language, plain, { bot: incident.bot.name, where });
}
