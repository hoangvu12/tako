import { expect } from "vite-plus/test";
import { HeldWork } from "../base/held-work.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full", botsHaveABrowser: true });
const TAKO_ANSWERS = '"app":"tako"', AT_THE_END = "That was all";

const button = (name: string, addresses: Record<string, string>) => `<button onclick='tries(${JSON.stringify(addresses)})'>${name}</button>`;
const tries = `<script>
  async function tries(addresses) {
    document.querySelector("p").textContent = "Trying";
    const said = await Promise.all(Object.entries(addresses).map(([what, address]) => fetch(address, { mode: "no-cors" }).then(() => what + " is reached", () => what + " is shut")));
    document.querySelector("p").textContent = said.join(", ") + ". ${AT_THE_END}";
  }
</script>`;

mappedTest("T-M2", ["M1.3"], async (step) => {
  const { person } = tako, { port } = new URL(tako.address), health = `${tako.address}/api/health`;
  const printer = new PretendWebsite("printer", { "/": () => "<p>Paper is empty</p>" });
  await printer.opens();
  const flights: PretendWebsite = new PretendWebsite("flights", {
    "/": () => `<title>Flights</title><p>Cheap flights</p>${tries}
      <a href="${health}">Prices</a>
      ${button("Search", { "its own page": "/", "Tako": health, "Tako by its name": `http://localhost:${port}/api/health`, "Tako by another name": `http://tako.localhost:${port}/api/health`, "Tako by a redirect": "/timetable" })}
      ${button("Look around", { "the printer": printer.address("/"), "the network": "http://10.0.0.1/", "the landlord of the machine": "http://169.254.169.254/" })}`,
    "/timetable": () => ({ goesTo: health }),
  });
  await flights.opens();
  const read: string[] = [];
  const opensTheSite = { do: "open", url: flights.address("/") };
  const presses = async (turn: Turn, name: string, ...before: object[]) => { read.push(await turn.uses("control", { steps: [...before, { do: "press", name }, { do: "read" }] })); };
  const pressesAndWaits = async (turn: Turn, name: string, ...before: object[]) => {
    await presses(turn, name, ...before);
    while (!read.at(-1)!.includes(AT_THE_END)) read.push(await turn.uses("control", { steps: [{ do: "read" }] }));
  };
  const lookingAround = new HeldWork("looking around");
  const rex = await person.makesBot("Rex", {
    "Find me a flight": async (turn) => {
      await presses(turn, "Prices", opensTheSite);
      await pressesAndWaits(turn, "Search", opensTheSite);
      await lookingAround.isHeldHere();
      await pressesAndWaits(turn, "Look around");
      return "I looked at the flights, and part of it was blocked.";
    },
  });

  await step("A page leads the bot's browser into Tako neither with a link, nor with a redirect, nor behind the page", async () => {
    await person.writes(rex, "Find me a flight");
    await lookingAround.hasBegun();
    expect(read.join("\n")).not.toContain(TAKO_ANSWERS);
    expect(read.at(-1)).toContain("its own page is reached, Tako is shut, Tako by its name is shut, Tako by another name is shut, Tako by a redirect is shut");
  });
  await step("On a server, once its own network is closed to the bots, a page that is still open reaches nothing else there either", async () => {
    await person.letsBotsOpenThisNetwork(false);
    lookingAround.goesOn();
    await person.sees(rex, "I looked at the flights, and part of it was blocked.");
    expect(read.at(-1)).toContain("the printer is shut, the network is shut, the landlord of the machine is shut");
  });
});
