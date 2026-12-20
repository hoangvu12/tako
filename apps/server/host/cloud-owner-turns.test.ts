import { describe, expect, it } from "vite-plus/test";
import { ownerTurnRefusal } from "../cloud-owner-turns.ts";
import { createCloudOwnerTurns } from "./cloud-owner-turns.ts";

const OWNER = "p_owner";
const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const own = { id: "m1", role: "user", sender: { id: OWNER } };

function owners({ lines = [own] as Record<string, unknown>[], room = false, openedBy = undefined as object | undefined } = {}) {
  const host = createCloudOwnerTurns({
    store: {
      groupByThread: () => (room ? { threadId: "t1" } : undefined),
      messagesFor: () => lines,
      botByThread: () => ({ id: "b1" }),
      taskByThread: () => ({ threadId: "t1", ...(openedBy ? { openedBy } : {}) }),
    } as never,
    directRequest: () => ({ messageId: "m1", generations: new Set(["g1"]) }),
    threadStarter: () => undefined,
    ownerPerson: (person) => person === OWNER,
    cardAnswerer: () => undefined,
    activeRoutineRun: () => null,
    ownerStartedRun: () => false,
    routineRunIsOwners: () => false,
  });
  if (room) host.roomTurnStarted("g1", { requestMessageId: "m1", cancelled: false } as never);
  return host;
}

const actsForOwner = (host: ReturnType<typeof owners>) => ownerTurnRefusal(host.cloudOwnerTurn(turn)) === null;

describe("which turns act for the owner", () => {
  it("the owner's own clean conversation does", () => {
    expect(actsForOwner(owners())).toBe(true);
  });
  it("a conversation a bot opened does not", () => {
    const opened = owners({ openedBy: { botId: "b2", name: "CoS", kind: "work", at: 1 } });
    expect(opened.cloudBotOpened("t1")).toBe(true);
    expect(actsForOwner(opened)).toBe(false);
    expect(owners().cloudBotOpened("t1")).toBe(false);
  });
  it("a room member turn acts for the line its run answers only while the run lasts", () => {
    const host = owners({ room: true });
    const run = host.roomRun("g1")!;
    expect(actsForOwner(host)).toBe(true);
    host.roomTurnEnded(run);
    expect(host.roomRun("g1")).toBeUndefined();
    expect(actsForOwner(host)).toBe(false);
  });
});
