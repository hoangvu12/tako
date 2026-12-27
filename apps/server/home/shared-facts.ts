import { z } from "zod";

import { readProfile, replaceProfile, type KnownFact, type Scope } from "../memory-library.ts";
import { digest, mergeEntries, seenOf, type AgreedVersions, type Entries, type SharedDoc } from "./docs.ts";

const factsSchema = z.array(z.object({
  text: z.string(), learnedAt: z.number(), writer: z.string().nullable(), writerName: z.string().nullable(), source: z.string().nullable(),
  messageId: z.string().nullable(), state: z.enum(["live", "history", "quarantine"]), approvedAt: z.number().nullable(),
}));

function entries(value: unknown): Entries<KnownFact> {
  const copies = new Map<string, number>();
  return factsSchema.parse(value).map((fact) => {
    const sentence = `${fact.state === "history" ? "history" : "current"}:${fact.text}`;
    const copy = (copies.get(sentence) ?? 0) + 1;
    copies.set(sentence, copy);
    return [`${copy}:${sentence}`, fact];
  });
}

const versions = {
  version: (fact: KnownFact) => JSON.stringify(fact),
  at: (fact: KnownFact) => (fact.state === "live" ? 1 : 0),
};

function mergeFacts(home: unknown, theirs: unknown, seen?: AgreedVersions): KnownFact[] {
  const earlierDay = new Map<string, number>();
  const merged = mergeEntries(entries(home), entries(theirs), seen, {
    ...versions,
    lost: (key, fact, winner) => { earlierDay.set(key, Math.min(fact.learnedAt, winner.learnedAt)); },
  });
  return merged.map(([key, fact]) => ({ ...fact, learnedAt: earlierDay.get(key) ?? fact.learnedAt }));
}

export function sharedFactsDoc({ scope, databaseWasDamaged }: { scope: Scope; databaseWasDamaged(): boolean }): SharedDoc {
  let toldOfDamage = false;
  return {
    name: "sharedFacts",
    stamp() {
      const facts = readProfile(scope);
      if (!toldOfDamage && databaseWasDamaged()) {
        toldOfDamage = true;
        throw new Error("the database was damaged, so a fact missing here was not forgotten");
      }
      return digest(JSON.stringify(facts));
    },
    read: () => readProfile(scope),
    write: (value) => replaceProfile(scope, factsSchema.parse(value)),
    merge: mergeFacts,
    joinsAgainAfterHomeRestore: true,
    seen: (value) => seenOf(entries(value), versions),
  };
}
