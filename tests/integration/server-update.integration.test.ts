import { expect } from "vite-plus/test";
import { installedTakoForThisFile } from "../base/installed-tako.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendReleasePage } from "../base/release-page.ts";
import { takoForThisFile } from "../base/tako.ts";

const MINUTE = 60_000, UNTIL_THE_NEXT_LOOK = 41 * MINUTE;
const releases = new PretendReleasePage();
const tako = takoForThisFile({ permissionMode: "full", installed: installedTakoForThisFile(releases) });

const looksAgain = () => tako.clock.goesOnTo(tako.clock.now() + UNTIL_THE_NEXT_LOOK, { mayTakoRestart: true });

mappedTest("T-S5", ["S3.1-not-signed"], async (step) => {
  await step("A package the release key did not sign is not installed", async () => {
    releases.offers("99.0.1", { signedBy: "somebody else" });
    await looksAgain();
    expect(releases.downloaded).toEqual([]);
    releases.offers("99.0.2", { isChangedAfterSigning: true });
    await looksAgain();
    expect(new Set(releases.downloaded)).toEqual(new Set(["99.0.2"]));
    const { looks } = releases;
    await looksAgain();
    expect(releases.looks, "the old version goes on looking").toBeGreaterThan(looks);
  });
});

mappedTest("T-S5", ["S3.1"], async (step) => {
  const { person } = tako;
  const mia = await person.makesBot("Mia", { "Good morning": async () => "Good morning, Ada." });
  await person.writes(mia, "Good morning");
  await person.seesTheEndOfTheTurn(mia, "Good morning, Ada.");
  const chat = async () => (await person.chatWith(mia)).map(({ id, role, text }) => ({ id, role, text }));
  const before = await chat();

  await step("A new version that does not start is taken back, and the old one runs again with all data", async () => {
    releases.offers("99.0.3", { starts: false });
    await looksAgain();
    await releases.seesTheStartOf("99.0.3");
    await tako.isBackByItself();
    expect(releases.started).toEqual(["99.0.3"]);
    expect(await chat()).toEqual(before);
    await person.writes(mia, "Good morning");
    await person.sees(mia, "Good morning, Ada.", 2);
  });

  await step("The bad version is not tried again", async () => {
    const { looks, downloaded: [...downloaded] } = releases;
    await looksAgain();
    expect(releases.downloaded).toEqual(downloaded);
    expect(releases.looks, "the old version goes on looking").toBeGreaterThan(looks);
  });
});

mappedTest("T-S5", ["S3.2"], async (step) => {
  const { person, clock } = tako;
  const isCounting = Promise.withResolvers<void>(), mayFinish = Promise.withResolvers<void>();
  const noa = await person.makesBot("Noa", {
    "Count the chairs": async () => {
      isCounting.resolve();
      await mayFinish.promise;
      return "There are twelve.";
    },
  });
  releases.offers("99.0.4");
  await tako.isSwitchedOffAndOn();

  await step("While a bot works the server does not update itself; it waits until the bot is done", async () => {
    const { looks, downloaded: [...downloaded] } = releases;
    await person.writes(noa, "Count the chairs");
    await isCounting.promise;
    await clock.goesOnTo(clock.now() + 3 * MINUTE, { mayCallsStayOpen: true, mayTakoRestart: true });
    expect(releases.downloaded).toEqual(downloaded);
    expect(releases.looks, "Tako looks again and again while the bot works").toBeGreaterThan(looks + 1);
    mayFinish.resolve();
    await person.seesTheEndOfTheTurn(noa, "There are twelve.");
    await clock.goesOnTo(clock.now() + 2 * MINUTE, { mayTakoRestart: true });
    await releases.seesTheStartOf("99.0.4");
  });
});
