import { describe, expect, it } from "vite-plus/test";

import type { CallLine } from "./contract.ts";
import { nothingStarted } from "./job-tools.ts";
import { NEWS_TOLD, ON_IT } from "./stand-in/call.ts";
import { startXaiStandIn, type XaiStandInCall } from "./stand-in/xai.ts";
import { call, pause, serviceAt, timesIn, using } from "./testing/service-calls.ts";

describe("what one service does on its own", () => {
  it("Grok forgets what the person did not hear, and takes a new voice and speed in the call", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("xai", standIn) }, { voice: "leo", speed: 1.2 });
    expect(remote.session).toMatchObject({ voice: "leo", audio: { output: { speed: 1.2 } } });
    remote.say("Once upon a time there was a sea.", 20);
    await sees(() => of("sound").length).toBeGreaterThan(2);
    remote.startTalking();
    await sees(() => of("cut-off").length).toBe(1);
    line.heard(of("cut-off")[0]!.turnId, 200.4, "Once");
    expect(await remote.until(() => remote.said("conversation.item.truncate")[0])).toMatchObject({ item_id: "voice_1", audio_end_ms: 200 });
    line.change({ voice: "eve", speed: 0.8 });
    await remote.until(() => remote.session.voice === "eve" && remote.session.audio.output.speed === 0.8);
  });

  it("Grok tells a result it was asked for just as it began to speak by itself", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("xai", standIn) });
    remote.say("Once there was a sea.", 1);
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "now" });
    await sees(() => remote.saidAloud).toEqual(["Once there was a sea.", `${NEWS_TOLD} The Falcon is the lightest.`]);
    await sees(() => of("voice-words").at(-1)?.text).toContain("The Falcon is the lightest.");
    expect(of("told").map(({ turnId }) => turnId)).toEqual([of("voice-words").at(-1)!.turnId]);
  });

  it("Grok says a result while a look-up takes long, and the look-up's answer after it", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("xai", standIn) });
    void remote.looksUp();
    await sees(() => of("look-up").length).toBe(1);
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await expect.poll(() => remote.saidAloud, { timeout: 3_000 }).toEqual([`${NEWS_TOLD} The Falcon is the lightest.`]);
    line.answerCalled(of("look-up")[0]!.lookUpId, "One page is still open.", "speak");
    await sees(() => remote.saidAloud).toEqual([`${NEWS_TOLD} The Falcon is the lightest.`, `${NEWS_TOLD} One page is still open.`]);
  }, 20_000);

  it("Grok says that it is on a job which real words made of a hand-over that was answered early", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("xai", standIn) });
    const answered = remote.handsOver("Weigh the laptops.");
    await sees(() => of("job").length).toBe(1);
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await answered;
    line.took(of("job")[0]!.jobId, "new-work");
    await sees(() => remote.saidAloud).toEqual([`${NEWS_TOLD} The Falcon is the lightest.`, ON_IT]);
  }, 20_000);

  it("Grok says a result once that it looks something up for first", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, of, sees, asksAgainLikeTheCall, toldAsSaid } = await call({ standIn, service: serviceAt("xai", standIn) });
    const result = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" } as const;
    asksAgainLikeTheCall(result);
    remote.looksUpBeforeItNextTellsNews();
    line.say(result);
    await sees(() => of("look-up").length).toBe(1);
    await pause(500);
    line.answerCalled(of("look-up")[0]!.lookUpId, "One page is still open.", "speak");
    await pause(7_000);
    expect({ said: timesIn(remote.saidAloud, result.full), told: toldAsSaid(), untold: of("untold") }).toEqual({ said: 1, told: [["r1", expect.stringContaining(result.full)]], untold: [] });
  }, 20_000);

  it("Grok says a result once also when it does not name the request a reply answers", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, asksAgainLikeTheCall, toldAsSaid } = await call({ standIn, service: serviceAt("xai", standIn) });
    const result = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" } as const;
    asksAgainLikeTheCall(result);
    remote.namesReplies = false;
    line.say(result);
    await pause(9_000);
    expect({ said: timesIn(remote.saidAloud, result.full), told: toldAsSaid() }).toEqual({ said: 1, told: [["r1", expect.stringContaining(result.full)]] });
  }, 20_000);

  it("Grok says a result although the person made a sound twice before it could be asked", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, of, sees, asksAgainLikeTheCall } = await call({ standIn, service: serviceAt("xai", standIn) });
    const answersTheHandOver = async (nth: number) => {
      void remote.handsOverNothing();
      await sees(() => of("job").length).toBe(nth);
      setTimeout(() => line.answerCalled(of("job")[nth - 1]!.jobId, nothingStarted("No work is going on."), "stay-silent"), 700);
    };
    const makesASound = async () => {
      remote.startTalking();
      await pause(400);
      expect(remote.said("response.create")).toEqual([]);
      remote.finishTalking("");
    };
    const result = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" } as const;
    asksAgainLikeTheCall(result);
    await answersTheHandOver(1);
    await pause(350);
    line.say(result);
    await pause(100);
    await makesASound();
    await pause(2_700);
    await answersTheHandOver(2);
    await pause(480);
    await makesASound();
    await pause(9_000);
    expect(timesIn(remote.saidAloud, "The Falcon is the lightest.")).toBe(1);
  }, 25_000);

  it("Grok says a late look-up's answer although the person spoke before it could be asked", async () => {
    const standIn = await using(startXaiStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("xai", standIn) });
    void remote.looksUp();
    await sees(() => of("look-up").length).toBe(1);
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await sees(() => of("voice-stopped").length).toBe(1);
    await pause(3_000);
    void remote.handsOverNothing();
    await sees(() => of("job").length).toBe(1);
    line.answerCalled(of("look-up")[0]!.lookUpId, "One page is still open.", "speak");
    await pause(500);
    remote.person("one moment");
    await sees(() => of("person-stopped").length).toBe(1);
    expect(timesIn(remote.saidAloud, "One page is still open.")).toBe(0);
    line.answerCalled(of("job")[0]!.jobId, nothingStarted("No work is going on."), "stay-silent");
    await pause(7_000);
    expect(timesIn(remote.saidAloud, "One page is still open.")).toBe(1);
  }, 25_000);

  describe("Grok, when a reply nobody asked for crosses the request to tell a result,", () => {
    const FULL = "The Falcon is the lightest.";
    const crossed = async (requestsArriveAfterMs: number, crosses: (kit: { line: CallLine; remote: XaiStandInCall }) => void) => {
      const standIn = await using(startXaiStandIn());
      const { line, remote, of, asksAgainLikeTheCall, toldAsSaid } = await call({ standIn, service: serviceAt("xai", standIn) });
      const result = { resultId: "r1", kind: "result", full: FULL, gist: "", when: "now" } as const;
      asksAgainLikeTheCall(result);
      remote.requestsArriveAfterMs = requestsArriveAfterMs;
      crosses({ line, remote });
      line.say(result);
      await pause(6_000);
      return { heard: timesIn(remote.saidAloud, FULL), untold: of("untold").length, told: toldAsSaid() };
    };
    const TOLD_ONCE = { heard: 1, untold: 0, told: [["r1", `${NEWS_TOLD} ${FULL}`]] };

    it.each([["before it sounds", 0], ["while it sounds", 120], ["when it is over", 600]])("credits only its own reply, when the request arrives %s", async (_when, arrivesAfterMs) => {
      expect(await crossed(arrivesAfterMs, ({ remote }) => remote.say("Once there was a sea.", 1))).toEqual(TOLD_ONCE);
    }, 15_000);

    it.each([["is refused before the hand-over is answered", 100, 400, 0], ["gets an empty reply of its own after that answer", 400, 100, 1]])("is heard once beside a silent hand-over, when the request %s", async (_when, arrivesAfterMs, answeredAfterMs, untold) => {
      expect(await crossed(arrivesAfterMs, ({ line, remote }) => {
        void remote.handsOverNothing();
        setTimeout(() => line.answerCalled("fc_1", nothingStarted("No work is going on."), "stay-silent"), answeredAfterMs);
      })).toEqual({ ...TOLD_ONCE, untold });
    }, 15_000);
  });

  describe("Grok, when the person starts to speak as a result is asked for,", () => {
    const FULL = "The Falcon is the lightest.";
    const askedAsThePersonStarts = async (personStarts: "with the request" | "before a sound" | "before it is refused" | "after the first words") => {
      const standIn = await using(startXaiStandIn());
      const { line, remote, of, sees, asksAgainLikeTheCall } = await call({ standIn, service: serviceAt("xai", standIn) });
      const result = { resultId: "r1", kind: "result", full: FULL, gist: "", when: "at-a-pause" } as const;
      asksAgainLikeTheCall(result);
      if (personStarts === "before a sound") remote.thinksForMs = 1_000;
      if (personStarts === "before it is refused") Object.assign(remote, { requestsArriveAfterMs: 150, answersRequests: "refuses" });
      void remote.handsOverNothing();
      await sees(() => of("job").length).toBe(1);
      line.say(result);
      line.answerCalled("fc_1", nothingStarted("No work is going on."), "stay-silent");
      if (personStarts !== "with the request") await remote.until(() => remote.said("response.create")[0]);
      if (personStarts === "after the first words") await sees(() => of("voice-words").length).toBeGreaterThan(0);
      remote.startTalking();
      await pause(400);
      if (personStarts === "before it is refused") expect(remote.said("response.create")).toHaveLength(1);
      remote.answersRequests = "as asked";
      remote.finishTalking("hm");
      await pause(9_000);
      const cut = of("cut-off").map(({ turnId }) => turnId), turns = new Map(of("voice-words").map(({ turnId, text }) => [turnId, text]));
      return {
        remote, requests: remote.said("response.create").length,
        heardWhole: timesIn([...turns].flatMap(([id, text]) => !cut.includes(id) && of("sound").some(({ turnId }) => turnId === id) ? [text] : []), FULL),
      };
    };

    it("says it once when their first sound crosses the request", async () => {
      const { heardWhole, requests } = await askedAsThePersonStarts("with the request");
      expect({ heardWhole, requests }).toEqual({ heardWhole: 1, requests: 1 });
    }, 25_000);

    it("says it once, after them, when they end the reply before it made a sound", async () => {
      const { heardWhole, requests } = await askedAsThePersonStarts("before a sound");
      expect({ heardWhole, requests }).toEqual({ heardWhole: 1, requests: 2 });
    }, 25_000);

    it("says it once, after them, when the refusal of the request arrives while they speak", async () => {
      const { heardWhole, requests } = await askedAsThePersonStarts("before it is refused");
      expect({ heardWhole, requests }).toEqual({ heardWhole: 1, requests: 2 });
    }, 25_000);

    it("is not asked again when they talk over it, and still knows it", async () => {
      const { remote, requests } = await askedAsThePersonStarts("after the first words");
      expect({ requests, begun: remote.saidAloud.length }).toEqual({ requests: 1, begun: 1 });
      expect(remote.knows.some((text) => text.includes(FULL))).toBe(true);
    }, 25_000);
  });
});
