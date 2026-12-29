import { describe, expect, it } from "vite-plus/test";

import { nothingStarted } from "./job-tools.ts";
import { startXaiStandIn, type XaiStandInCall } from "./stand-in/xai.ts";
import { call, pause, serviceAt, timesIn, using } from "./testing/service-calls.ts";

describe.concurrent("what one service does on its own", () => {
  describe("Grok, when it does not take a request to speak,", () => {
    const RESULT = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" } as const;
    const SECOND = { ...RESULT, resultId: "r2", full: "The Heron is sold out." } as const;
    const MOST_REQUESTS = 5;
    const refusing = async (answersRequests: XaiStandInCall["answersRequests"] = "refuses") => {
      const standIn = await using(startXaiStandIn());
      const calling = await call({ standIn, service: serviceAt("xai", standIn) });
      calling.asksAgainLikeTheCall(RESULT, SECOND);
      calling.remote.answersRequests = answersRequests;
      return { ...calling, requests: () => calling.remote.said("response.create").length };
    };

    it("is asked a few times and no more, gets the words once, and still tells what comes later", async () => {
      const { line, remote, of, sees, requests } = await refusing();
      line.say(RESULT);
      await sees(requests).toBe(MOST_REQUESTS);
      await pause(5_000);
      expect(requests()).toBe(MOST_REQUESTS);
      expect(remote.askedToSay).toHaveLength(1);
      expect(of("told")).toEqual([]);
      remote.answersRequests = "as asked";
      line.say(SECOND);
      await sees(() => timesIn(remote.saidAloud, SECOND.full)).toBe(1);
    }, 30_000);

    it("is asked no more often when it hands over nothing after each refusal, and gets the words once", async () => {
      const { line, remote, of, sees, requests } = await refusing();
      line.say(RESULT);
      for (let nth = 1; nth < MOST_REQUESTS; nth += 1) {
        await sees(requests).toBe(nth);
        await pause(50);
        void remote.handsOverNothing();
        await sees(() => of("job").length).toBe(nth);
        line.answerCalled(of("job")[nth - 1]!.jobId, nothingStarted("No work is going on."), "stay-silent");
      }
      await sees(requests).toBe(MOST_REQUESTS);
      await pause(6_000);
      expect(requests()).toBe(MOST_REQUESTS);
      expect(timesIn(remote.askedToSay, RESULT.full)).toBe(1);
    }, 30_000);

    it("is asked for a look-up's answer a few times and no more", async () => {
      const { line, remote, of, sees, requests } = await refusing();
      void remote.looksUp();
      await sees(() => of("look-up").length).toBe(1);
      line.answerCalled(of("look-up")[0]!.lookUpId, "One page is still open.", "speak");
      await sees(requests).toBe(MOST_REQUESTS);
      await pause(5_000);
      expect(requests()).toBe(MOST_REQUESTS);
    }, 30_000);

    it.each([["refuses with another code"], ["not at all"]] as const)("says the result once all the same when it answers the first request thus: %s", async (answersFirst) => {
      const { line, remote, toldAsSaid, requests } = await refusing(answersFirst);
      line.say(RESULT);
      await remote.until(() => requests() === 1);
      await pause(200);
      remote.answersRequests = "as asked";
      await pause(9_000);
      expect({ said: timesIn(remote.saidAloud, RESULT.full), requests: requests(), told: toldAsSaid() }).toEqual({ said: 1, requests: 2, told: [["r1", expect.stringContaining(RESULT.full)]] });
    }, 20_000);

    it("is not asked again when the error was about something else, and says what came meanwhile too", async () => {
      const { line, remote, toldAsSaid } = await refusing("after an error about something else");
      line.say(RESULT);
      await remote.until(() => remote.said("response.create")[0]);
      await pause(100);
      line.say({ ...SECOND, when: "now" });
      await pause(9_000);
      expect([RESULT, SECOND].map(({ full }) => timesIn(remote.saidAloud, full))).toEqual([1, 1]);
      expect(toldAsSaid()).toEqual([["r1", expect.stringContaining(RESULT.full)], ["r2", expect.stringContaining(SECOND.full)]]);
    }, 20_000);

    it("is asked once more and then no longer when it cancels every reply while nobody speaks", async () => {
      const { line, of, requests } = await refusing("cancels every reply");
      line.say(RESULT);
      await pause(8_000);
      expect({ requests: requests(), told: of("told") }).toEqual({ requests: 2, told: [] });
    }, 20_000);

    it("says both results when the reply to the first calls a look-up that is never answered", async () => {
      const { line, remote, of, sees, toldAsSaid } = await refusing("as asked");
      remote.looksUpBeforeItNextTellsNews();
      line.say(RESULT);
      await sees(() => of("look-up").length).toBe(1);
      line.say(SECOND);
      await pause(10_000);
      expect([RESULT, SECOND].map(({ full }) => timesIn(remote.saidAloud, full))).toEqual([1, 1]);
      expect(toldAsSaid().map(([resultId]) => resultId).toSorted()).toEqual(["r1", "r2"]);
    }, 20_000);

    it("says both results when it starts a reply to the first and leaves it without sound or end", async () => {
      const { line, remote, toldAsSaid, requests } = await refusing("starts a reply and leaves it");
      line.say(RESULT);
      await remote.until(() => requests() === 1);
      await pause(200);
      remote.answersRequests = "as asked";
      line.say(SECOND);
      await remote.until(() => remote.saidAloud.length > 0, 25_000);
      await pause(4_000);
      expect([RESULT, SECOND].map(({ full }) => timesIn(remote.saidAloud, full))).toEqual([1, 1]);
      expect(toldAsSaid().map(([resultId]) => resultId).toSorted()).toEqual(["r1", "r2"]);
    }, 35_000);

    it("says a result once whose first sound comes six seconds after its reply starts", async () => {
      const { line, remote, toldAsSaid } = await refusing("as asked");
      remote.thinksForMs = 6_000;
      line.say(RESULT);
      await pause(14_000);
      expect(timesIn(remote.saidAloud, RESULT.full)).toBe(1);
      expect(toldAsSaid()).toEqual([["r1", expect.stringContaining(RESULT.full)]]);
    }, 20_000);

    it.each([["before", 400], ["after", 0]])("says two results once each when the second lands %s the refusal of the first", async (_when, requestsArriveAfterMs) => {
      const { line, remote, of, sees, toldAsSaid, requests } = await refusing();
      remote.requestsArriveAfterMs = requestsArriveAfterMs;
      void remote.handsOverNothing();
      await sees(() => of("job").length).toBe(1);
      line.say(RESULT);
      line.answerCalled("fc_1", nothingStarted("No work is going on."), "stay-silent");
      await remote.until(() => requests() === 1);
      await pause(200);
      line.say(SECOND);
      await pause(250);
      remote.answersRequests = "as asked";
      await pause(9_000);
      expect([RESULT, SECOND].map(({ full }) => timesIn(remote.saidAloud, full))).toEqual([1, 1]);
      expect(toldAsSaid().toSorted()).toEqual([["r1", expect.stringContaining(RESULT.full)], ["r2", expect.stringContaining(SECOND.full)]]);
    }, 20_000);
  });
});
