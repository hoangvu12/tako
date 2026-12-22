import type { Design } from "../../../packages/shared/design/design.ts";
import { reachablePeers, reachRefusal, type RosterMember } from "../peer-roster.ts";
import type { DesignStore } from "./store.ts";

export interface OtherBotsDeps {
  designs: Pick<DesignStore, "design">;
  botsHere(): readonly RosterMember[];
  botAnywhere(botId: string): RosterMember | null | undefined;
  botNamed(from: RosterMember, nameOrId: string): Promise<{ id: string } | { error: string }>;
  otherDeviceOf(botId: string): string | null;
}

export function createOtherBots({ designs, botsHere, botAnywhere, botNamed, otherDeviceOf }: OtherBotsDeps) {
  return {
    async readable(fromId: string, nameOrId: string): Promise<{ id: string; name: string } | { error: string }> {
      const from = botAnywhere(fromId)!;
      const found = await botNamed(from, nameOrId);
      if ("error" in found) return found;
      const target = botAnywhere(found.id)!;
      const refusal = target.id === fromId ? null : reachRefusal(from, target);
      if (refusal) return { error: refusal };
      const device = otherDeviceOf(target.id);
      return device
        ? { error: `${target.name} lives on ${device}, and Designs there can't be read from this device yet. Ask ${target.name} for what you need, with coordinate_bots.` }
        : { id: target.id, name: target.name };
    },
    toCopy(fromId: string, designId: string): Design | undefined {
      const from = botAnywhere(fromId)!;
      return [from, ...reachablePeers(botsHere(), from)].map(({ id }) => designs.design(id, designId)).find((design) => design !== null);
    },
  };
}
