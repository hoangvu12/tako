import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendVoiceService } from "../base/pretend-voice-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const service = new PretendVoiceService();
const tako = takoForThisFile({ permissionMode: "full", voiceService: service });
const TAKO_MISSES_A_PAGE_WITHIN_MS = 20_000;

mappedTest("T-K2", ["K1.2"], async (step) => {
  const { person } = tako;
  const mia = await person.makesBot("Mia", {});
  await person.choosesTheVoiceService("deepgram", "pretend-voice-key");
  const calls = async () => {
    const call = await person.calls(mia);
    expect(service.linesOpen).toBe(1);
    return call;
  };
  const theLineIsClosed = async () => await person.findsOut("the paid line is closed", async () => expect(service.linesOpen).toBe(0));

  await step("Hung up, the paid line to the voice service is closed", async () => {
    await (await calls()).isHungUp();
    await theLineIsClosed();
  });
  await step("So it is when the page of the call is closed", async () => {
    (await calls()).losesItsPage();
    await theLineIsClosed();
  });
  await step("And soon after the connection is lost without a word", async () => {
    (await calls()).losesItsConnection();
    await tako.clock.goesOnTo(tako.clock.now() + TAKO_MISSES_A_PAGE_WITHIN_MS);
    await theLineIsClosed();
    expect(service.linesTaken).toBe(3);
  });
});
