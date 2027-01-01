import { expect } from "vite-plus/test";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile, type Tako } from "../base/tako.ts";

interface Kept { id: string; name: string; value: unknown }

const SECOND = 1_000;
const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network });

const theDeskIsHome = async () => {
  await desk.person.makesThisComputerHome();
  await attic.person.seesHomeOnAnotherComputer();
};
const callsThem = async ({ person }: Tako, name: string) => { await person.asks("PATCH", "/api/config", { profile: { name } }); };
const speaks = async ({ person }: Tako, language: string) => { await person.asks("PATCH", "/api/config", { language }); };
const aMomentPasses = async () => { await Promise.all([desk, attic].map(({ clock }) => clock.goesOnTo(clock.now() + SECOND, { mayCallsStayOpen: true }))); };
const bothShow = async (name: string, language: string) => {
  for (const { person } of [desk, attic]) {
    await person.findsOut(`both show ${name} and ${language}`, async () => expect(await person.asks("GET", "/api/config")).toMatchObject({ language, profile: { name } }));
  }
};

mappedTest("T-N4", ["N3.1"], async (step) => {
  await theDeskIsHome();
  await callsThem(desk, "Ada");
  await speaks(desk, "fr");
  await bothShow("Ada", "fr");

  await step("Changed on both computers while they can't reach each other, a setting is on both what it was changed to last", async () => {
    network.line.isCut();
    await callsThem(desk, "Ada at the desk");
    await speaks(attic, "de");
    await aMomentPasses();
    await callsThem(attic, "Ada in the attic");
    await speaks(desk, "es");
    network.line.isMended();
    await attic.hearsFromItsOtherComputers();
    await bothShow("Ada in the attic", "es");
  });
  await step("What lost can still be fetched, and then stands on both", async () => {
    const { kept } = await attic.person.asks<{ kept: Kept[] }>("GET", "/api/kept-values");
    expect(kept.map(({ value }) => value)).toEqual(expect.arrayContaining(["de", "Ada at the desk"]));
    for (const { id } of kept) await attic.person.asks("POST", `/api/kept-values/${id}/use`);
    await bothShow("Ada at the desk", "de");
  });
});

mappedTest("T-N4", ["N3.2-damaged"], async (step) => {
  const { person } = desk, damaged = "these are no logins any more";
  await theDeskIsHome();
  await person.savesLogin("bank.localhost", "ada", "plum-tree-7", []);
  await attic.person.findsOut("the attic has the login", async () => expect(await attic.person.logins()).toEqual(["bank.localhost"]));

  await step("A computer with a damaged list of logins takes none from the other one, and keeps the damaged file when a new login is saved", async () => {
    await attic.isSwitchedOffAndOn(() => attic.spoilsItsFileOfLogins(damaged));
    await attic.hearsFromItsOtherComputers();
    await callsThem(attic, "Ada of the damaged attic");
    await person.findsOut("the desk has heard from the attic", async () => expect(await person.asks("GET", "/api/config")).toMatchObject({ profile: { name: "Ada of the damaged attic" } }));
    expect(await person.logins()).toEqual(["bank.localhost"]);
    await attic.person.savesLogin("shop.localhost", "ada", "pear-tree-3", []);
    await person.findsOut("the desk has the new login too", async () => expect(await person.logins()).toEqual(["bank.localhost", "shop.localhost"]));
    expect(attic.filesWith(damaged)).toHaveLength(1);
  });
});

mappedTest("T-N4", ["N3.2-lost"], async (step) => {
  await theDeskIsHome();
  await callsThem(desk, "Ada");
  await speaks(desk, "de");
  await bothShow("Ada", "de");

  await step("A computer that lost its file of settings undoes nothing that was changed meanwhile", async () => {
    await attic.isSwitchedOffAndOn(async () => {
      attic.losesItsFileOfSettings();
      await callsThem(desk, "Ada, still here");
      await speaks(desk, "fr");
    });
    await attic.hearsFromItsOtherComputers();
    await bothShow("Ada, still here", "fr");
  });
});

mappedTest("T-N4", ["N3.2-home-away"], async (step) => {
  await theDeskIsHome();
  const { webAi } = attic, theirOwnAi = await attic.person.connectsTheirOwnAi(webAi.address, "sk-only-at-home-9Zq1");
  await desk.person.seesTheKeyOfTheirOwnAi("9Zq1");
  const noa = await attic.person.makesBot("Noa", { "Good morning": async () => "Good morning, Ada." }, theirOwnAi);
  const ben = await attic.person.makesBot("Ben", { "Good morning": async () => "Good morning from Ben." }, "program");

  await step("While Home is away, a message to a bot that needs a key from there waits, and goes out by itself afterwards", async () => {
    network.line.isCut();
    await attic.hearsFromItsOtherComputers();
    await attic.person.writes(noa, "Good morning");
    await attic.person.writes(ben, "Good morning");
    await attic.person.sees(ben, "Good morning from Ben.");
    expect(await attic.person.hasHeard(noa, "Good morning, Ada.")).toEqual([]);
    network.line.isMended();
    await attic.hearsFromItsOtherComputers();
    await attic.person.seesTheEndOfTheTurn(noa, "Good morning, Ada.");
    expect(await attic.person.hasHeard(noa, "Good morning, Ada.")).toHaveLength(1);
  });
});
