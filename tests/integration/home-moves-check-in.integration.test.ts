import { expect } from "vite-plus/test";
import { checksIn } from "../base/check-in-offers.ts";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`);
const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network, startsAt: at("11:59") });
const came: string[] = [], aboutThePlants = "Your plants are dry.";
const attic = takoForThisFile({ permissionMode: "full", standsIn: network, startsAt: at("11:59") }, async () => {
  await desk.person.makesThisComputerHome();
  await attic.person.seesHomeOnAnotherComputer();
  await attic.person.seesTheMainBotOn("another computer");
  await desk.person.turnsTheCheckInOn(checksIn("Your plants are dry", async (turn) => {
    came.push("check-in");
    await turn.uses("check_in_message", { text: aboutThePlants, about: "the plants" });
    return "I wrote to them.";
  }));
  await desk.person.wantsCheckIns("every two hours");
  const basil = await attic.person.makesBot("Basil", { "plants look dry": async () => "Give them water." });
  await attic.person.writes(basil, "My plants look dry");
  await attic.person.sees(basil, "Give them water.");
});

mappedTest("T-N3", ["N2.2-check-in"], async (step) => {
  await step("After Home moves and the check-in is switched on there, it comes from the new Home, once though the old one is still on", async () => {
    await attic.person.makesThisComputerHome();
    const mainBotNow = await attic.person.seesTheMainBotOn("this computer");
    await desk.person.seesTheMainBotOn("another computer");
    await attic.person.asks("PATCH", "/api/check-in", { enabled: true });
    await attic.person.wantsCheckIns("every two hours");
    await Promise.all([desk, attic].map(({ clock }) => clock.goesOnTo(at("12:06"), { mayCallsStayOpen: true })));
    await attic.person.sees(mainBotNow, aboutThePlants);
    expect(came).toEqual(["check-in"]);
  });
});
