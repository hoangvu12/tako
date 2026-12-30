import { createHash } from "node:crypto";
import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { AiFails } from "../base/pretend-ai.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";

const PASSWORD = "harbour-Violin-38-tram", WEATHER_KEY = "barometer-Lantern-52-moss";
const COMPANY_KEY = ["sk", "ant", "api03", "q7".repeat(16)].join("-");
const tako = takoForThisFile({ permissionMode: "full", botsHaveABrowser: true });

async function isLookedForWhereAnswersStand(answer: string, bot: WireBot): Promise<void> {
  await tako.person.isNotified(bot, answer);
  expect(await tako.placesWith(answer)).toEqual(expect.arrayContaining(["the live connection", "the answer of /api/notifications", `the answer of /api/threads/${bot.threadId}/export?format=markdown`]));
}

mappedTest("T-I1", ["I1.1", "M3.1"], async (step) => {
  const { person } = tako;
  const bank = new PretendWebsite("bank", {
    "/": () => `<title>Bank</title><form method="post" action="/enter"><label>Name <input name="name" autocomplete="username"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>`,
    "/enter": ({ form }) => form.password === PASSWORD ? { goesTo: "/account", signsIn: "Ada" } : "Wrong password",
    "/account": ({ signedInAs }) => `<title>Account</title><h1>Welcome, ${signedInAs}</h1>`,
  });
  await bank.opens();
  let readOffThePage = "";
  const noa = await person.makesBot("Noa", {
    "Look at my account": async (turn) => {
      await turn.uses("control", { steps: [{ do: "open", url: bank.address("/") }] });
      await turn.uses("fill_login", { submit: false });
      readOffThePage += await turn.uses("eval", { script: "document.querySelector('[type=password]').value" });
      readOffThePage += await turn.uses("snapshot", {});
      readOffThePage += await turn.uses("control", { steps: [{ do: "read" }] });
      const account = await turn.uses("control", { steps: [{ do: "press", name: "Sign in" }, { do: "read" }] });
      return account.includes("Welcome, Ada") ? "You are signed in." : "I can't get in.";
    },
  });
  await person.asks("PATCH", `/api/bots/${noa.id}`, { recordBrowserSteps: true });
  await person.savesLogin("bank.localhost", "ada", PASSWORD, [noa]);

  await step("A bot signs in with a saved login", async () => {
    await person.writes(noa, "Look at my account");
    await person.sees(noa, "You are signed in.");
    expect(bank.got).toEqual([{ site: "bank", page: "/enter", form: { name: "ada", password: PASSWORD } }]);
  });

  await step("Right after it was filled in, the bot cannot read the password off the page", async () => {
    expect(readOffThePage).toContain("ada");
    expect(readOffThePage).not.toContain(PASSWORD);
  });

  await step("No recorded line of the browser's steps shows the password", async () => {
    const recorded = JSON.stringify(await person.asks("GET", `/api/threads/${noa.threadId}/evidence`));
    expect(recorded).toContain("Signed in with the saved login");
    expect(recorded).not.toContain(PASSWORD);
  });

  await step("The password stands neither in the chat, an export, a notification, the log, an answer of the server, a file nor what the AI was given", async () => {
    await isLookedForWhereAnswersStand("You are signed in.", noa);
    expect(await tako.placesWith(PASSWORD)).toEqual([]);
  });
});

mappedTest("T-I1", ["I1.1-key"], async (step) => {
  const { person } = tako;
  let commandSaid = "";
  const mia = await person.makesBot("Mia", {
    "How is the weather": async (turn) => {
      await turn.uses("request_credential", { label: "Weather key", reason: "To ask for the weather.", delivery: "ref" });
      return "Type the key on the card.";
    },
    "The person saved Weather key": async (turn) => {
      const [placeholder] = /⟦tako:[^⟧]+⟧/.exec(await turn.uses("use_secret", { name: "Weather key" }))!;
      const printsKeyAndFingerprint = `const { KEY } = process.env; console.log(KEY, require("node:crypto").createHash("sha256").update(KEY).digest("hex"))`;
      commandSaid = await turn.uses("agents_run_command", { command: `KEY="${placeholder}" tako-secret node -e '${printsKeyAndFingerprint}'` });
      return "It is sunny.";
    },
  });

  await step("A bot uses a saved key in a command", async () => {
    await person.writes(mia, "How is the weather");
    await person.typesTheSecretOnTheCard(mia, WEATHER_KEY);
    await person.sees(mia, "It is sunny.");
    expect(commandSaid).toContain(createHash("sha256").update(WEATHER_KEY).digest("hex"));
  });

  await step("The key stands neither in the chat, an export, a notification, the log, an answer of the server, a file nor what the AI was given", async () => {
    await isLookedForWhereAnswersStand("It is sunny.", mia);
    expect(await tako.placesWith(WEATHER_KEY)).toEqual([]);
  });
});

mappedTest("T-I1", ["A7.1", "A9.2"], async (step) => {
  const { person } = tako;
  let commandSaid = "";
  const bo = await person.makesBot("Bo", {
    "Show me the settings": async (turn) => {
      commandSaid = await turn.uses("run_command", { command: `node -e 'console.log("key:", ["sk", "ant", "api03", "q7".repeat(16)].join("-"))'` });
      return "There they are.";
    },
    "Write a poem": async () => { throw new AiFails(`The account ada@example.com with the key ${COMPANY_KEY} may not use this model.`); },
    "Say hello": async () => "Hello.",
  });

  await step("A key in a command's output is masked, live, in what is stored and for the AI", async () => {
    await person.writes(bo, "Show me the settings");
    await person.sees(bo, "There they are.");
    expect(commandSaid).toContain("key:");
    expect(await tako.placesWith(COMPANY_KEY)).toEqual([]);
  });

  await step("When an AI fails and names a key and an email address, the key stands nowhere and the address not in the log", async () => {
    await person.writes(bo, "Write a poem");
    await person.writes(bo, "Say hello");
    await person.sees(bo, "Hello.");
    expect(await tako.placesWith("may not use this model")).toContain("the server's log");
    expect(await tako.placesWith("ada@example.com")).not.toContain("the server's log");
    expect(await tako.placesWith(COMPANY_KEY)).toEqual([]);
  });
});

mappedTest("T-I3", ["I1.3"], async (step) => {
  const { person } = tako;
  const typed = "lighthouse-Marmot-64-fern";
  const library = new PretendWebsite("library", {
    "/": () => `<title>Library</title><form method="post" action="/enter"><label>Name <input name="name" autocomplete="username"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>`,
    "/enter": ({ form }) => form.password === typed ? { goesTo: "/loans", signsIn: "Ada" } : "Wrong password",
    "/loans": ({ signedInAs }) => `<title>Loans</title><p>${signedInAs} has two books</p>`,
  });
  await library.opens();
  let secondTime = "";
  const zoe = await person.makesBot("Zoe", {
    "What did I borrow": async (turn) => {
      await turn.uses("control", { steps: [{ do: "open", url: library.address("/") }] });
      await turn.uses("request_credential", { credential_id: "login", site: library.address("/"), reason: "Your loans are behind a login." });
      return "Type your login on the card.";
    },
    "the person typed their login": async (turn) => {
      await turn.uses("fill_login", {});
      const loans = await turn.uses("control", { steps: [{ do: "read" }] });
      return loans.includes("Ada has two books") ? "You have two books." : "I can't see your loans.";
    },
    "Sign in once more": async (turn) => {
      await turn.uses("control", { steps: [{ do: "open", url: library.address("/") }] });
      secondTime = await turn.uses("fill_login", {});
      return "I can't sign in again.";
    },
  });

  await step("The bot goes on by itself and signs in with what the person typed", async () => {
    await person.writes(zoe, "What did I borrow");
    await person.typesTheLoginOnTheCard(zoe, "ada", typed, { remember: false });
    await person.sees(zoe, "You have two books.");
    expect(library.got).toEqual([{ site: "library", page: "/enter", form: { name: "ada", password: typed } }]);
  });

  await step("The password stands neither in the chat, an export, a notification, the log, an answer of the server, a file nor what the AI was given", async () => {
    await isLookedForWhereAnswersStand("You have two books.", zoe);
    expect(await tako.placesWith(typed)).toEqual([]);
  });

  await step("With \"Save to Vault\" off nothing is in the Vault, and the bot cannot sign in with it again", async () => {
    expect(JSON.stringify(await person.asks("GET", "/api/logins"))).not.toContain("library.localhost");
    await person.writes(zoe, "Sign in once more");
    await person.sees(zoe, "I can't sign in again.");
    expect(secondTime).toContain("no saved logins");
    expect(library.got).toHaveLength(1);
  });
});
