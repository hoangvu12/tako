import { SEAL_LABELS } from "../desktop/app-names.mjs";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { z } from "zod";
import { writeFileAtomic } from "./atomic.ts";

const fileSchema = z.object({ version: z.literal(1), environmentId: z.string().uuid(), computers: z.array(z.object({ id: z.string().uuid() })) }).strict();

export interface SharedComputer { id: string; name: string }

export function sharedComputerId(environmentId: string): string {
  const bytes = createHash("sha1").update(`${SEAL_LABELS.workspaceComputer}${environmentId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 15) | 80;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface BotPlacement { computer?: string; vpsAlias?: string }

export const sharedComputerOwner = (id: string): string => `computer_${id}`;

/** The one cloud computer this workspace's bots share, remembered from the first time a bot is placed on it. */
export class SharedComputers {
  private created = false;
  private problem?: string;
  private readonly file: string;
  private readonly environmentId: string;
  constructor(file: string, environmentId: string) {
    this.file = file;
    this.environmentId = environmentId;
    try {
      if (!existsSync(file)) return;
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 100_000) throw new Error("unsafe registry file");
      const saved = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      if (saved.environmentId !== environmentId) throw new Error("registry belongs to another workspace; its computers were not transferred");
      this.created = saved.computers.some(({ id }) => id === sharedComputerId(environmentId));
    } catch (error) {
      this.problem = `The shared computer's registry could not be loaded: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  /** The shared computer, or nothing before its first use. */
  list(): SharedComputer[] {
    if (this.problem) throw Object.assign(new Error(this.problem), { status: 503 });
    return this.created ? [this.computer] : [];
  }
  ownedBy(ownerId: string): SharedComputer | undefined {
    return this.list().find(({ id }) => sharedComputerOwner(id) === ownerId);
  }
  forBot(bot: BotPlacement, sharing: boolean): SharedComputer | undefined {
    if (!this.wouldJoin(bot) || !sharing) return undefined;
    if (!this.list().length) this.create();
    return this.computer;
  }
  /** Whether sharing puts this bot on the shared computer instead of its own; never creates it. */
  wouldJoin(bot: BotPlacement): boolean {
    return (bot.computer === undefined || bot.computer === "cloud") && !bot.vpsAlias;
  }
  private get computer(): SharedComputer {
    return { id: sharedComputerId(this.environmentId), name: "Shared computer" };
  }
  private create(): void {
    writeFileAtomic(this.file, JSON.stringify({ version: 1, environmentId: this.environmentId, computers: [{ id: this.computer.id }] }), { mode: 0o600 });
    this.created = true;
  }
}
