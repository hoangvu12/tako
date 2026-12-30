import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const PASSWORD = "harbour-Violin-38-tram", WEATHER_KEY = "barometer-Lantern-52-moss";
const COPY = "/api/vault-copy/export";
const oldComputer = takoForThisFile({ permissionMode: "full" }), newComputer = takoForThisFile({ permissionMode: "full" });

interface Copied { logins: { site: string; username: string; password: string }[]; secrets: { label: string; value: string }[] }

mappedTest("T-I6", ["I6.1"], async (step) => {
  const { person } = oldComputer;
  let botWasTold = "";
  const mia = await person.makesBot("Mia", {
    "Copy my Vault": async (turn) => {
      const asks = `fetch("${oldComputer.address}${COPY}", { method: "POST", headers: { "content-type": "application/json" }, body: process.argv[1] }).then(async (answer) => console.log(answer.status, await answer.text()))`;
      botWasTold = await turn.uses("agents_run_command", { command: `node -e '${asks}' '${JSON.stringify(everything)}'` });
      return "I tried.";
    },
  });
  await person.savesLogin("bank.localhost", "ada", PASSWORD, [mia]);
  await person.savesKey("Weather key", WEATHER_KEY, [mia]);
  const [{ logins: [login] }, { secrets: [key] }] = await Promise.all([
    person.asks<{ logins: { id: string }[] }>("GET", "/api/logins"),
    person.asks<{ secrets: { id: string }[] }>("GET", "/api/saved-secrets"),
  ]);
  const everything = { logins: [login!.id], secrets: [key!.id] };

  await step("The server's own computer, a phone, a chat-only device, a bot and a stranger are refused", async () => {
    const [ownComputer, stranger, phone, chatOnly] = await Promise.all([
      oldComputer.answersAProgram("POST", COPY, everything),
      fetch(oldComputer.address + COPY, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify(everything) }),
      oldComputer.personOnAnotherDevice("with a token"),
      oldComputer.personOnAnotherDevice("for chats only"),
    ]);
    expect(ownComputer).toEqual({ status: 403, said: { error: expect.stringContaining("Only your own app") } });
    expect([stranger.status, await stranger.text()]).toEqual([403, expect.stringContaining("pair this device")]);
    await expect(phone.asks("POST", COPY, everything)).rejects.toThrow("answered with 403");
    await expect(chatOnly.asks("POST", COPY, everything)).rejects.toThrow("answered with 403");
    await person.writes(mia, "Copy my Vault");
    await person.sees(mia, "I tried.");
    expect(botWasTold).toContain("403");
  });

  const copied = await step("The person's own app, signed in there, gets the chosen login and key", async () => {
    const app = await oldComputer.personOnAnotherDevice("in the app's window");
    const vault = await app.asks<Copied>("POST", COPY, everything);
    expect(vault).toMatchObject({ logins: [{ site: "bank.localhost", username: "ada", password: PASSWORD }], secrets: [{ label: "Weather key", value: WEATHER_KEY }] });
    return vault;
  });

  await step("Saved on the other computer, a bot there can use both", async () => {
    const measures = async (turn: Turn, wanted: Record<string, string>) => {
      const [placeholder] = /⟦tako:[^⟧]+⟧/.exec(await turn.uses("use_secret", wanted)) ?? [];
      return await turn.uses("run_command", { command: `VALUE="${placeholder}" tako-secret node -e 'console.log("letters:", process.env.VALUE.length)'` });
    };
    const lengths: string[] = [];
    const leo = await newComputer.person.makesBot("Leo", {
      "Use what came over": async (turn) => {
        lengths.push(await measures(turn, { name: "bank.localhost", field: "password" }), await measures(turn, { name: "Weather key" }));
        return "Both work.";
      },
    }, "program");
    const [{ site, username, password }] = copied.logins as [Copied["logins"][number]], [{ label, value }] = copied.secrets as [Copied["secrets"][number]];
    await newComputer.person.savesLogin(site, username, password, [leo]);
    await newComputer.person.savesKey(label, value, [leo]);
    await newComputer.person.writes(leo, "Use what came over");
    await newComputer.person.sees(leo, "Both work.");
    expect(lengths).toEqual([expect.stringContaining(`letters: ${PASSWORD.length}`), expect.stringContaining(`letters: ${WEATHER_KEY.length}`)]);
  });
});
