import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";

const TWO_STARTS_OF_CHROME_AND_A_RESTART_MS = 30_000;
const tako = takoForThisFile({ permissionMode: "full", botsHaveABrowser: true });

async function opensASite(name: string): Promise<PretendWebsite> {
  const site = new PretendWebsite(name, {
    "/": ({ signedInAs }) => `<title>${name}</title><p>${name} knows ${signedInAs ?? "nobody"}</p><a href="/sign-in">Sign in</a>`,
    "/sign-in": () => ({ goesTo: "/", signsIn: "Ada" }),
  });
  await site.opens();
  return site;
}

mappedTest("T-M2", ["M1.2"], async (step) => {
  const { person } = tako, sites = [await opensASite("bank"), await opensASite("library")];
  const readsBoth = async (turn: Turn, page: string) => {
    const shown: string[] = [];
    for (const site of sites) shown.push(await turn.uses("control", { steps: [{ do: "open", url: site.address(page) }] }));
    return shown.map((words) => /(bank|library) knows \w+/.exec(words)?.[0]).join(", ");
  };
  const mia = await person.makesBot("Mia", {
    "Sign in": (turn) => readsBoth(turn, "/sign-in"),
    "Who are you there": (turn) => readsBoth(turn, "/"),
  });
  await person.writes(mia, "Sign in");
  await person.sees(mia, "bank knows Ada, library knows Ada");
  expect(await person.sitesThatKnow(mia)).toEqual(expect.arrayContaining(["bank.localhost", "library.localhost"]));

  await step("After a restart the site that the person signed the bot out of doesn't know it, and another site still does", async () => {
    await person.signsOutOf("bank.localhost", mia);
    await tako.isSwitchedOffAndOn();
    await person.writes(mia, "Who are you there");
    await person.sees(mia, "bank knows nobody, library knows Ada");
    const known = await person.sitesThatKnow(mia);
    expect({ bank: known.includes("bank.localhost"), library: known.includes("library.localhost") }).toEqual({ bank: false, library: true });
  });
}, "", TWO_STARTS_OF_CHROME_AND_A_RESTART_MS);
