import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const HALF_AN_HOUR = 1_800_000;
const lit = (room: string) => ({ tool: "light_lamp", input: { room } });
const tako = takoForThisFile({ permissionMode: "supervised" });

async function aBotThatAsksInEach(...rooms: string[]) {
  const { person } = tako;
  const house = new PretendService("house", { light_lamp: "changes" });
  await person.adds(house);
  const noa = await person.makesBot("Noa", Object.fromEntries(rooms.map((room) => [`Light the ${room}`, async (turn: Turn) => {
    await turn.uses("light_lamp", { room });
    return `The ${room} is lit, or it was not allowed.`;
  }])));
  const isAskedAbout = async (room: string) => {
    await person.writes(noa, `Light the ${room}`);
    return await person.isAskedOnACard(noa);
  };
  return { house, noa, isAskedAbout };
}

mappedTest("T-G5", ["G4.3-runs-out"], async (step) => {
  const { person, clock } = tako;
  const { house, noa, isAskedAbout } = await aBotThatAsksInEach("kitchen");
  await step("Nobody answers a card: the step does not run, not even with a yes that comes too late", async () => {
    const card = await isAskedAbout("kitchen");
    await clock.goesOnTo(clock.now() + HALF_AN_HOUR, { mayCallsStayOpen: true });
    await person.sees(noa, "The kitchen is lit, or it was not allowed.");
    await Promise.allSettled([person.saysYes(noa, card)]);
    expect(house.got).toEqual([]);
  });
});

mappedTest("T-G5", ["G4.3-stopped"], async (step) => {
  const { person } = tako;
  const { house, noa, isAskedAbout } = await aBotThatAsksInEach("hall", "bath");
  await step("The person stops the bot while a card is open: the step does not run", async () => {
    const card = await isAskedAbout("hall");
    await person.stops(noa);
    await Promise.allSettled([person.saysYes(noa, card)]);
    await person.saysYes(noa, await isAskedAbout("bath"));
    await person.sees(noa, "The bath is lit, or it was not allowed.");
    expect(house.got).toEqual([lit("bath")]);
  });
});

mappedTest("T-G5", ["G4.3-killed"], async (step) => {
  const { person } = tako;
  const { house, noa, isAskedAbout } = await aBotThatAsksInEach("attic", "cellar");
  await step("Tako is killed while a card is open: the step does not run", async () => {
    const card = await isAskedAbout("attic");
    await tako.isKilledAndStartsAgain();
    await Promise.allSettled([person.saysYes(noa, card)]);
    await person.saysYes(noa, await isAskedAbout("cellar"));
    await person.sees(noa, "The cellar is lit, or it was not allowed.");
    expect(house.got).toEqual([lit("cellar")]);
  });
});
