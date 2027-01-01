import type { Page } from "playwright-core";
import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";
import { shows } from "../base/window.ts";

const PASSWORD = "harbour-Violin-38-tram", MINUTE = 60_000;
const tako = takoForThisFile({ permissionMode: "full", botsHaveABrowser: true });

const asksFor = (field: string, sentTo: string, focus = "autofocus") => `<title>${field}</title><form method="post" action="${sentTo}"><label>${field} <input name="${field}" ${focus}></label><button>Next</button></form>`;

function pretendLibrary(focusOnThePassword?: string) {
  return new PretendWebsite("library", {
    "/": ({ signedInAs }) => signedInAs ? `<title>Loans</title><p>${signedInAs} has two books</p>` : asksFor("Name", "/password"),
    "/password": () => asksFor("Password", "/enter", focusOnThePassword),
    "/enter": ({ form }) => form.Password === PASSWORD ? { goesTo: "/", signsIn: "Ada" } : asksFor("Password again", "/enter"),
  });
}

const asksForASignIn = (library: PretendWebsite) => async (turn: Turn) => {
  await turn.uses("control", { steps: [{ do: "open", url: library.address("/") }] });
  await turn.uses("request_sign_in", { site: library.address("/"), reason: "Your loans are behind a login." });
  return "Please sign in.";
};

const types = async (app: Page, bot: WireBot, pageBefore: string, text: string, pageAfter: string) => {
  await shows(app.getByRole("tab", { name: pageBefore }));
  const page = app.getByRole("textbox", { name: `${bot.name}’s page` });
  await page.fill(text);
  const keyIsUp = app.waitForResponse((answer) => answer.url().includes("/browser/action") && !!answer.request().postData()?.includes("keyUp"));
  await page.press("Enter");
  await keyIsUp;
  await shows(app.getByRole("tab", { name: pageAfter }));
};

const takesOver = async (app: Page) => {
  await shows(app.getByRole("log").getByText("Please sign in."));
  await app.getByRole("button", { name: "Take over" }).click();
};

mappedTest("T-I4", ["I2.1"], async (step) => {
  const { person } = tako;
  const library = pretendLibrary();
  await library.opens();
  let saw = "";
  const kai = await person.makesBot("Kai", {
    "What did I borrow": asksForASignIn(library),
    "Can you see it?": async (turn) => {
      saw = await turn.uses("control", { steps: [{ do: "read" }, { do: "press", name: "Next" }] });
      return "I can't look while you type.";
    },
    "finished signing in": async (turn) => {
      const page = await turn.uses("control", { steps: [{ do: "read" }] });
      return page.includes("Ada has two books") ? "You have two books." : "I can't see your loans.";
    },
  });
  const app = await person.opensTheApp();
  await person.writes(kai, "What did I borrow");
  await takesOver(app);
  const typedTheName = { site: "library", page: "/password", form: { Name: "ada" } };

  await step("While the person types, the bot sees nothing of the page and does nothing there", async () => {
    await types(app, kai, "Name", "ada", "Password");
    await person.writes(kai, "Can you see it?");
    await person.sees(kai, "I can't look while you type.");
    expect(saw).toContain("paused while a person controls this browser");
    expect(saw).not.toContain("Password");
    expect(library.got).toEqual([typedTheName]);
  });

  await step("After Done the bot goes on by itself, signed in", async () => {
    await types(app, kai, "Password", PASSWORD, "Loans");
    await app.getByRole("button", { name: "Done", exact: true }).click();
    await shows(app.getByRole("log").getByText("You have two books."));
    expect(library.got).toEqual([typedTheName, { site: "library", page: "/enter", form: { Password: PASSWORD } }]);
  });
});

async function makesLea() {
  const { person } = tako;
  const withoutABlinkingCursor = "", library = pretendLibrary(withoutABlinkingCursor);
  await library.opens();
  const lea = await person.makesBot("Lea", {
    "What did I borrow": asksForASignIn(library),
    "Can you see it?": async (turn) => {
      const page = await turn.uses("control", { steps: [{ do: "read" }] });
      return /Password/.exec(page)?.[0] ?? "I can't look while you have the browser.";
    },
  });
  await person.writes(lea, "What did I borrow");
  const answers = async (answer: string) => {
    await person.writes(lea, "Can you see it?");
    await person.sees(lea, answer);
  };
  const takesOverAndTypesTheName = async () => {
    const app = await person.opensTheApp();
    await takesOver(app);
    await types(app, lea, "Name", "ada", "Password");
    await answers("I can't look while you have the browser.");
    return app;
  };
  return { takesOverAndTypesTheName, answers };
}

mappedTest("T-I4", ["M2.1-loses-the-connection"], async (step) => {
  const { takesOverAndTypesTheName, answers } = await makesLea();
  await step("The person takes over and loses the connection: after a while the bot can go on", async () => {
    const app = await takesOverAndTypesTheName();
    await app.close();
    await tako.clock.goesOnTo(tako.clock.now() + 3 * MINUTE, { mayCallsStayOpen: true });
    await answers("Password");
  });
});

mappedTest("T-I4", ["M2.1-walks-away"], async (step) => {
  const { takesOverAndTypesTheName, answers } = await makesLea();
  await step("The person takes over and walks away: after a while the bot can go on", async () => {
    await takesOverAndTypesTheName();
    await tako.clock.goesOnTo(tako.clock.now() + 6 * MINUTE, { mayCallsStayOpen: true });
    await answers("Password");
  });
});
