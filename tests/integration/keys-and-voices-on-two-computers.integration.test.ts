import { expect } from "vite-plus/test";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const network = new HomeNetwork();
const grandma = { name: "Grandma", recording: "00 12 24 36 48 60 72 84 96", copy: "how Grandma sounds" };
const grandpa = { name: "Grandpa", copy: "how Grandpa sounds" };
const desk = takoForThisFile({ permissionMode: "full", standsIn: network, voices: [grandma, grandpa] });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network });

mappedTest("T-I5", ["I5.1-two-computers"], async (step) => {
  const lastFour = "7Q4x", key = `sk-both-computers-${lastFour}`, { webAi } = desk;
  const greets = { "Good morning": async () => "Good morning, Ada." };
  await desk.person.makesThisComputerHome();
  await attic.person.seesHomeOnAnotherComputer();
  const theirOwnAi = await attic.person.connectsTheirOwnAi(webAi.address, key);
  const [mia, noa] = await Promise.all([desk.person.makesBot("Mia", greets, theirOwnAi), attic.person.makesBot("Noa", greets, theirOwnAi)]);

  await step("A key saved on one computer works for a bot on the other", async () => {
    await desk.person.seesTheKeyOfTheirOwnAi(lastFour);
    await desk.person.writes(mia, "Good morning");
    await desk.person.sees(mia, "Good morning, Ada.");
    expect(new Set(webAi.keysUsed)).toEqual(new Set([key]));
  });

  await step("Removed while that computer is off, it is used on neither", async () => {
    await attic.isSwitchedOff();
    webAi.keysUsed.length = 0;
    await desk.person.asks("PATCH", "/api/config", { openaiCompat: { key: "" } });
    await attic.isSwitchedOn();
    await attic.person.seesHomeOnAnotherComputer();
    await Promise.all([desk.person.writes(mia, "Good morning"), attic.person.writes(noa, "Good morning")]);
    await Promise.all([desk.person.isTold(mia, "No API key"), attic.person.isTold(noa, "No API key")]);
    expect(webAi.keysUsed).not.toContain(key);
  });
});

async function theAtticHasTheVoiceOfTheDesk(id: string, name: string) {
  await attic.person.letsTheBotSpeakWith(await attic.person.makesBot(`Reads like ${name}`, {}), id);
  await attic.person.seesTheVoiceOfAnotherComputer(id, { name });
}

const filesOnEachComputerWith = (words: string) => [desk, attic].map((computer) => computer.filesWith(words).length);

mappedTest("T-I5", ["K4.2-two-computers"], async (step) => {
  const id = "own-grandma", { recording, copy } = grandma;
  await theAtticHasTheVoiceOfTheDesk(id, "Grandma");

  await step("Deleted on one computer, a voice is gone from the other too", async () => {
    expect(filesOnEachComputerWith(recording)).toEqual([1, 1]);
    await desk.person.asks("DELETE", `/api/voice/own/${id}`);
    await attic.hearsFromItsOtherComputers();
    await attic.person.seesTheVoiceOfAnotherComputer(id, { missing: "own-voice-gone" });
    expect(filesOnEachComputerWith(recording)).toEqual([0, 0]);
    expect(filesOnEachComputerWith(copy)).toEqual([0, 0]);
  });
});

mappedTest("T-I5", ["K4.2-computer-that-was-off"], async (step) => {
  const id = "own-grandpa", { copy } = grandpa;
  await theAtticHasTheVoiceOfTheDesk(id, "Grandpa");

  await step("Deleted while the other computer is off, it is gone there as soon as that one is on again", async () => {
    expect(filesOnEachComputerWith(copy)).toEqual([1, 1]);
    await attic.isSwitchedOff();
    await desk.person.asks("DELETE", `/api/voice/own/${id}`);
    await attic.isSwitchedOn();
    await attic.hearsFromItsOtherComputers();
    await attic.losesEveryFileWith(copy);
    expect(filesOnEachComputerWith(copy)).toEqual([0, 0]);
  });
});
