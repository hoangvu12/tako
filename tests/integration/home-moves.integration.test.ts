import { expect } from "vite-plus/test";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const timeZone = "UTC", at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`);
const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network, startsAt: at("11:59") });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network, startsAt: at("11:59") });

mappedTest("T-N3", ["N2.1"], async (step) => {
  await desk.person.makesBot("Mia", {});

  await step("A computer of somebody else on the same network is told nothing", async () => {
    expect(await desk.isAskedForItsBots("the person's other computer")).toEqual({ status: 200, said: expect.stringContaining("Mia") });
    expect(await desk.isAskedForItsBots("somebody else's computer")).toEqual({ status: 403, said: expect.not.stringContaining("Mia") });
  });
});

mappedTest("T-N3", ["N2.2"], async (step) => {
  const came: string[] = [];
  const comes = (what: string) => async () => {
    came.push(what);
    return `Here is the ${what}.`;
  };
  await desk.person.makesThisComputerHome();
  await attic.person.seesHomeOnAnotherComputer();
  const mainBot = await attic.person.seesTheMainBotOn("another computer");
  await desk.person.givesAnAiTo(mainBot, {
    "Remind me of the kettle": async (turn) => {
      await turn.uses("wait_until", { label: "kettle", kind: "time", at: new Date(at("12:03")).toISOString(), follow_up: "Speak of the kettle" });
      return "I will.";
    },
    "Speak of the kettle": comes("reminder"),
    "Speak of the news": comes("routine"),
  });
  await Promise.all([
    desk.person.makesRoutine(mainBot, "news", "Speak of the news", { day: "12:01", timeZone }),
    desk.person.writes(mainBot, "Remind me of the kettle"),
  ]);
  await desk.person.sees(mainBot, "I will.");

  await step("After Home moves, the main bot's routine and its reminder come from the new Home, once each though the old one is still on", async () => {
    await attic.person.makesThisComputerHome();
    const mainBotNow = await attic.person.seesTheMainBotOn("this computer");
    await desk.person.seesTheMainBotOn("another computer");
    await Promise.all([desk, attic].map(({ clock }) => clock.goesOnTo(at("12:04"), { mayCallsStayOpen: true })));
    for (const words of ["Here is the routine.", "Here is the reminder."]) await attic.person.sees(mainBotNow, words);
    expect(came.toSorted()).toEqual(["reminder", "routine"]);
  });
});
