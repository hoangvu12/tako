import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const LAST_FOUR = "7Q4x", KEY = `sk-own-server-pretend-${LAST_FOUR}`;
const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-I5", ["I5.1"], async (step) => {
  const { person, webAi } = tako;
  const keyInSettings = async () => (await person.asks<{ openaiCompat: { configured: boolean; last4?: string } }>("GET", "/api/config")).openaiCompat;
  const theirOwnAi = await person.connectsTheirOwnAi(webAi.address, KEY);
  const greets = { "Good morning": async () => "Good morning, Ada." };
  const [mia, noa] = await Promise.all(["Mia", "Noa"].map((name) => person.makesBot(name, greets, theirOwnAi))) as [WireBot, WireBot];

  await step("A bot works with the key that was saved", async () => {
    await person.writes(mia, "Good morning");
    await person.sees(mia, "Good morning, Ada.");
    expect(new Set(webAi.keysUsed)).toEqual(new Set([KEY]));
  });

  await step("The key is shown nowhere in full, only its last four characters", async () => {
    expect(await keyInSettings()).toMatchObject({ configured: true, last4: LAST_FOUR });
    expect(await tako.placesWith(LAST_FOUR)).toContain("the answer of /api/config");
    expect(await tako.placesWith(KEY)).toEqual([]);
  });

  await step("Removed, it is used no more, also not after a restart", async () => {
    webAi.keysUsed.length = 0;
    await person.asks("PATCH", "/api/config", { openaiCompat: { key: "" } });
    await person.writes(mia, "Good night");
    await person.isTold(mia, "No API key");
    await tako.isSwitchedOffAndOn();
    await person.writes(noa, "Good night");
    await person.isTold(noa, "No API key");
    expect(webAi.keysUsed).toEqual([]);
    expect(await keyInSettings()).toMatchObject({ configured: false });
  });
});

mappedTest("T-I5", ["K4.2"], async (step) => {
  const { person } = tako;
  const voices = async () => (await person.asks<{ voices: { id: string; name: string }[] }>("GET", "/api/voice/own")).voices;
  const recording = "Grandma reads the letter aloud", copy = "how Grandma sounds";
  await tako.getsAFinishedVoice({ name: "Grandma", recording, copy });
  const [grandma] = await voices();

  await step("Deleted, a voice leaves neither its recording nor its copy on the disk", async () => {
    expect(await tako.placesWith(recording)).toHaveLength(1);
    expect(await tako.placesWith(copy)).toHaveLength(1);
    await person.asks("DELETE", `/api/voice/own/${grandma!.id}`);
    expect(await voices()).toEqual([]);
    expect(await tako.placesWith(recording)).toEqual([]);
    expect(await tako.placesWith(copy)).toEqual([]);
  });
});
