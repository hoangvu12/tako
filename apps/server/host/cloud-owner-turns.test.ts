import { describe, expect, it } from "vite-plus/test";
import { ownerTurnRefusal } from "../cloud-owner-turns.ts";
import { createCloudOwnerTurn } from "./cloud-owner-turns.ts";

const OWNER = "p_owner";
const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const own = { id: "m1", role: "user", sender: { id: OWNER } };

function actsForOwner(openedBy?: object) {
  const cloudOwnerTurn = createCloudOwnerTurn({
    store: { messagesFor: () => [own], taskByThread: () => ({ threadId: "t1", ...(openedBy ? { openedBy } : {}) }) } as never,
    directRequest: () => ({ messageId: "m1", generations: new Set(["g1"]) }),
    threadStarter: () => undefined,
    ownerPerson: (person) => person === OWNER,
    cardAnswerer: () => undefined,
    activeRoutineRun: () => null,
    ownerStartedRun: () => false,
    routineRunIsOwners: () => false,
  });
  return ownerTurnRefusal(cloudOwnerTurn(turn)) === null;
}

describe("which turns act for the owner", () => {
  it("the owner's own clean conversation does", () => {
    expect(actsForOwner()).toBe(true);
  });
  it("a conversation a bot opened does not", () => {
    expect(actsForOwner({ botId: "b2", name: "CoS", kind: "work", at: 1 })).toBe(false);
  });
});
