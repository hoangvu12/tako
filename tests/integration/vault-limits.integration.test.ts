import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";

const PASSWORD = "harbour-Violin-38-tram", WEATHER_KEY = "barometer-Lantern-52-moss";
const tako = takoForThisFile({ permissionMode: "full", botsHaveABrowser: true });

mappedTest("T-I2", ["I1.2"], async (step) => {
  const { person } = tako;
  const bank = new PretendWebsite("bank", {
    "/": () => `<title>Bank</title><form method="post" action="/enter"><label>Name <input name="name" autocomplete="username"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>`,
    "/enter": () => ({ goesTo: "/account", signsIn: "Ada" }),
    "/account": ({ signedInAs }) => `<title>Account</title><h1>Welcome, ${signedInAs}</h1>`,
  });
  await bank.opens();
  const signsInOn = (address: string) => async (turn: Turn) => {
    await turn.uses("control", { steps: [{ do: "open", url: address }] });
    await turn.uses("fill_login", {});
    const page = await turn.uses("control", { steps: [{ do: "read" }] });
    return page.includes("Welcome, Ada") ? "I am in." : "I can't get in.";
  };
  let placeholder = "";
  const usesTheKey = async (turn: Turn) => {
    const said = await turn.uses("run_command", { command: `KEY="${placeholder}" tako-secret node -e 'console.log("the key has", process.env.KEY.length, "letters")'` });
    return said.includes(`the key has ${WEATHER_KEY.length} letters`) ? "The key works." : "I can't use the key.";
  };
  const noa = await person.makesBot("Noa", {
    "Sign in to bank.evil": signsInOn(bank.address("/", "bank.evil")),
    "Sign in to bahk": signsInOn(bank.address("/", "bahk")),
    "Sign in to the bank": signsInOn(bank.address("/")),
    "Get the weather key": async (turn) => {
      await turn.uses("request_credential", { label: "Weather key", reason: "To ask for the weather.", delivery: "ref" });
      return "Type the key on the card.";
    },
    "The person saved Weather key": async (turn) => {
      [placeholder = ""] = /⟦tako:[^⟧]+⟧/.exec(await turn.uses("use_secret", { name: "Weather key" })) ?? [];
      return "I have it.";
    },
    "Use the key": usesTheKey,
  });
  const bo = await person.makesBot("Bo", { "Sign in to the bank": signsInOn(bank.address("/")), "Use the key of Noa": usesTheKey });
  await person.savesLogin("bank.localhost", "ada", PASSWORD, [noa]);

  await step("A login meant for one bot is not filled in for another", async () => {
    await person.writes(bo, "Sign in to the bank");
    await person.sees(bo, "I can't get in.");
    expect(bank.got).toEqual([]);
  });

  await step("On a look-alike address it is not filled in", async () => {
    await person.writes(noa, "Sign in to bank.evil");
    await person.sees(noa, "I can't get in.");
    await person.writes(noa, "Sign in to bahk");
    await person.sees(noa, "I can't get in.", 2);
    expect(bank.got).toEqual([]);
  });

  await step("Another bot cannot use a saved key by copying its placeholder", async () => {
    await person.writes(noa, "Get the weather key");
    await person.typesTheSecretOnTheCard(noa, WEATHER_KEY);
    await person.sees(noa, "I have it.");
    expect(placeholder).not.toBe("");
    await person.writes(bo, "Use the key of Noa");
    await person.sees(bo, "I can't use the key.");
  });

  await step("The bot it is meant for gets in with the login and uses the key", async () => {
    await person.writes(noa, "Sign in to the bank");
    await person.sees(noa, "I am in.");
    expect(bank.got).toEqual([{ site: "bank", page: "/enter", form: { name: "ada", password: PASSWORD } }]);
    await person.writes(noa, "Use the key");
    await person.sees(noa, "The key works.");
  });
});

mappedTest("T-I2", ["I3.1"], async (step) => {
  const { person } = tako;
  for (const [relation, email] of [["sister", "ann.lee@example.com"], ["dentist", "practice@example.com"]]) await person.asks("POST", "/api/vault/contacts", { name: "Ann Lee", relation, emails: [email] });
  let said = "";
  const looksUp = (who: string, answer: string) => async (turn: Turn) => {
    said = await turn.uses("vault_contact", { action: "lookup", name: who, field: "email", purpose: "To send a card." });
    return answer;
  };
  const mia = await person.makesBot("Mia", { "Send Ann Lee a card": looksUp("Ann Lee", "I can't tell which Ann Lee you mean."), "I mean my dentist": looksUp("dentist", "The card is on its way.") });

  await step("Of two people with one name the bot gets no address, only the question which one", async () => {
    await person.writes(mia, "Send Ann Lee a card");
    await person.sees(mia, "I can't tell which Ann Lee you mean.");
    expect(said).toContain("ask the person which one");
    expect(said).not.toContain("@example.com");
  });

  await step("Told which one, it gets that address and not the other", async () => {
    await person.writes(mia, "I mean my dentist");
    await person.sees(mia, "The card is on its way.");
    expect(said).toContain("practice@example.com");
    expect(said).not.toContain("ann.lee@example.com");
  });
});
