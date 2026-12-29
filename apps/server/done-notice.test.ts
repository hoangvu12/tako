import { describe, expect, it } from "vite-plus/test";

import { createDoneNotice } from "./done-notice.ts";

const notice = (state: { awaiting?: Set<string>; queued?: Set<string>; working?: Set<string>; carryingOn?: Set<string> } = {}) => createDoneNotice({
  awaitingTeammates: (threadId) => state.awaiting?.has(threadId) ?? false,
  queuedFollowUp: (_botId, threadId) => state.queued?.has(threadId) ?? false,
  ownWorkRunning: (_botId, threadId) => state.working?.has(threadId) ?? false,
  carriesOnByItself: (threadId) => state.carryingOn?.has(threadId) ?? false,
});
const turn = (patch: Partial<Parameters<ReturnType<typeof notice>["atTurnEnd"]>[0]> = {}) =>
  ({ botId: "pen", threadId: "t", review: false, ok: true, routine: false, shows: true, ...patch });

describe("when a turn's end is news", () => {
  it("notifies a plain finished turn, as before", () => {
    expect(notice().atTurnEnd(turn())).toBe("notify");
  });

  it("holds the done of a turn that handed work off, and notifies once when the reviewed answer lands", () => {
    const awaiting = new Set(["t"]);
    const done = notice({ awaiting });
    expect(done.atTurnEnd(turn())).toBe("hold");
    expect(done.owes("t")).toBe(true);
    awaiting.clear();
    expect(done.atTurnEnd(turn({ review: true }))).toBe("notify");
    expect(done.owes("t")).toBe(false);
    expect(done.atTurnEnd(turn({ review: true }))).toBe("quiet");
  });

  it("keeps holding through a review that hands work off again, and notifies at the last round's answer", () => {
    const awaiting = new Set(["t"]);
    const done = notice({ awaiting });
    expect(done.atTurnEnd(turn())).toBe("hold");
    expect(done.atTurnEnd(turn({ review: true }))).toBe("hold");
    awaiting.clear();
    expect(done.atTurnEnd(turn({ review: true }))).toBe("notify");
  });

  it("keeps a review nobody held a done for quiet, like an incident review", () => {
    expect(notice().atTurnEnd(turn({ review: true }))).toBe("quiet");
  });

  it("lets a failed review clear the debt quietly: its failure notifies on its own", () => {
    const done = notice({ awaiting: new Set(["t"]) });
    done.atTurnEnd(turn());
    expect(done.atTurnEnd(turn({ review: true, ok: false }))).toBe("quiet");
    expect(done.owes("t")).toBe(false);
  });

  it("sends no done for a turn that failed after writing some text: its failure is reported on its own", () => {
    expect(notice().atTurnEnd(turn({ ok: false }))).toBe("quiet");
  });

  it("holds the done while the chat's own threads run, and notifies once at the turn that ends after the last result", () => {
    const working = new Set(["t"]);
    const done = notice({ working });
    expect(done.atTurnEnd(turn())).toBe("hold");
    expect(done.atTurnEnd(turn())).toBe("hold");
    working.clear();
    expect(done.atTurnEnd(turn())).toBe("notify");
    expect(done.owes("t")).toBe(false);
  });

  it("holds the done of a turn the person's queued message continues", () => {
    expect(notice({ queued: new Set(["t"]) }).atTurnEnd(turn())).toBe("hold");
  });

  it("forgets what a stopped hand-off owed once the person stops it or starts a new turn", () => {
    const done = notice({ awaiting: new Set(["t"]) });
    done.atTurnEnd(turn());
    done.forget("t");
    expect(done.atTurnEnd(turn({ review: true }))).toBe("quiet");
  });

  it("notifies with what was said last when the turn that ends the job shows nothing", () => {
    const awaiting = new Set(["t"]);
    const done = notice({ awaiting });
    done.atTurnEnd(turn());
    awaiting.clear();
    expect(done.atTurnEnd(turn({ review: true, shows: false }))).toBe("notify-last-said");
    expect(done.atTurnEnd(turn({ shows: false }))).toBe("quiet");
  });

  it("keeps what is owed through a turn the bot carries on from by itself, and owes nothing for one that belongs to no job", () => {
    const awaiting = new Set(["t"]), carryingOn = new Set(["t"]);
    const done = notice({ awaiting, carryingOn });
    done.atTurnEnd(turn());
    awaiting.clear();
    expect(done.atTurnEnd(turn({ review: true, shows: false }))).toBe("hold");
    carryingOn.clear();
    expect(done.atTurnEnd(turn({ shows: false }))).toBe("notify-last-said");
    carryingOn.add("t");
    expect(done.atTurnEnd(turn({ shows: false }))).toBe("hold");
    carryingOn.clear();
    expect(done.atTurnEnd(turn({ shows: false }))).toBe("quiet");
  });

  it("notifies once for a job that ends without another turn, and not while other work in the chat goes on", () => {
    const awaiting = new Set(["t"]);
    const done = notice({ awaiting });
    done.atTurnEnd(turn());
    expect(done.endedWithoutTurn("pen", "t")).toBe(false);
    awaiting.clear();
    expect(done.endedWithoutTurn("pen", "t")).toBe(true);
    expect(done.endedWithoutTurn("pen", "t")).toBe(false);
  });

  it("leaves routine runs to their own rules", () => {
    expect(notice({ awaiting: new Set(["t"]), queued: new Set(["t"]) }).atTurnEnd(turn({ routine: true }))).toBe("notify");
  });
});
