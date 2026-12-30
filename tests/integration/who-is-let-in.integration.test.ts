import { expect } from "vite-plus/test";
import { FOR_CHATS_ONLY, FOR_EVERYBODY, FOR_THE_OWNER, letsIn } from "../base/addresses.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const SECOND = 1_000, MINUTE = 60 * SECOND, WRONG_CODES_AT_MOST = 10;
const EVERY_ADDRESS = [...FOR_EVERYBODY, ...FOR_CHATS_ONLY, ...FOR_THE_OWNER];
const from = (address: string) => ({ "x-forwarded-for": address, "x-forwarded-proto": "https" });
const tako = takoForThisFile({ permissionMode: "supervised" });

mappedTest("T-N1", ["N1.1"], async (step) => {
  const { person } = tako;
  const page = { "sec-fetch-site": "cross-site", "sec-fetch-dest": "empty" };
  const onlyTheOpenOnesAnswer = async (caller: Record<string, string>) => {
    expect(await letsIn(tako.address, caller, EVERY_ADDRESS)).toEqual({
      "GET /api/health": '{"app":"tako"}',
      "POST /api/auth/pair": 401,
      "POST /api/pair": 401,
      "POST /api/mobile/redeem": 400,
      "GET /api/page-files/xx/": 404,
      "GET /api/app-tokens/callback": 400,
      "POST /api/app-tokens/callback": 400,
      "GET /api/connectors/sign-in-page/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx": 404,
      "POST /api/connectors/sign-in-page/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx": 404,
    });
  };

  await step("A stranger is refused at every address but the few that let one sign in", async () => {
    await onlyTheOpenOnesAnswer(from("198.51.100.1"));
  });

  await step("So is a device that was signed out", async () => {
    const lostPhone = await tako.personOnAnotherDevice();
    const { current } = await lostPhone.asks<{ current: string }>("GET", "/api/auth/sessions");
    await person.asks("DELETE", `/api/auth/sessions/${current}`);
    await onlyTheOpenOnesAnswer({ ...lostPhone.signIn });
  });

  await step("So is a website open in a browser on the same computer", async () => {
    await onlyTheOpenOnesAnswer({ ...page, origin: "http://localhost:3000" });
    await onlyTheOpenOnesAnswer(page);
  });
});

mappedTest("T-N1", ["N1.2"], async (step) => {
  const { person, clock } = tako;
  const makesACode = async () => (await person.asks<{ code: string }>("POST", "/api/auth/pairing", {})).code;
  const types = async (code: string, address: string) => {
    const response = await fetch(`${tako.address}/api/auth/pair`, { method: "POST", headers: { "content-type": "application/json", ...from(address) }, body: JSON.stringify({ code }) });
    return response.status;
  };

  await step("A code works once", async () => {
    const code = await makesACode();
    expect(await types(code, "198.51.100.2")).toBe(200);
    expect(await types(code, "198.51.100.2")).toBe(401);
  });

  await step("A code no longer works after five minutes", async () => {
    const code = await makesACode();
    await clock.goesOnTo(clock.now() + 5 * MINUTE + SECOND, { mayCallsStayOpen: true });
    expect(await types(code, "198.51.100.2")).toBe(401);
  });

  await step("After ten wrong codes even the right one is refused for a minute", async () => {
    const code = await makesACode();
    for (let wrong = 0; wrong < WRONG_CODES_AT_MOST; wrong += 1) expect(await types("AAAA-AAAA-AAAA", "198.51.100.3")).toBe(401);
    expect(await types(code, "198.51.100.3")).toBe(429);
    await clock.goesOnTo(clock.now() + MINUTE + SECOND, { mayCallsStayOpen: true });
    expect(await types(code, "198.51.100.3")).toBe(200);
  });
});

mappedTest("T-N1", ["N1.3"], async (step) => {
  const { person } = tako;
  const house = new PretendService("house", { light_lamp: "changes" });
  await person.adds(house);
  const mia = await person.makesBot("Mia", {
    "Light the kitchen": async (turn: Turn) => {
      await turn.uses("light_lamp", { room: "kitchen" });
      return "The kitchen is lit.";
    },
    "Good morning": async () => "Good morning, Ada.",
  });
  const guest = await tako.personOnAnotherDevice("for chats only");

  await step("A device for chats only writes to a bot, answers its card, makes a routine and changes how the bot looks", async () => {
    await guest.writes(mia, "Light the kitchen");
    await guest.saysYes(mia, await guest.isAskedOnACard(mia));
    await guest.sees(mia, "The kitchen is lit.");
    expect(house.got).toHaveLength(1);
    await guest.makesRoutine(mia, "Morning", "Good morning", { day: "08:00", timeZone: "UTC" });
    expect(await person.idOfRoutine("Morning")).toBeTruthy();
    await guest.asks("PATCH", `/api/bots/${mia.id}`, { color: "purple" });
  });

  await step("It is refused everywhere else, and cannot change what a bot may do", async () => {
    expect(await letsIn(tako.address, { ...guest.signIn }, FOR_THE_OWNER)).toEqual({});
    expect(await guest.isRefused("PATCH", `/api/bots/${mia.id}`, { composio: false })).toContain("was answered with 403");
  });

  await step("The owner's settings stand neither in what it reads nor in its live view, also after it connects again", async () => {
    const [ownersLive, guestsLive] = await Promise.all([person.watchesLive(), guest.watchesLive()]);
    const ownerSaves = (email: string) => person.asks("PUT", "/api/config", { profile: { name: "Ada", email } });
    await ownerSaves("ada@example.com");
    await Promise.all([ownersLive.shows("ada@example.com"), guestsLive.shows('"name":"Ada"')]);
    guestsLive.close();
    await ownerSaves("ada@new.example");
    await person.writes(mia, "Good morning");
    await person.sees(mia, "Good morning, Ada.");
    await guestsLive.open(tako.address, { ...guest.signIn });
    await guestsLive.shows('"resumed":true');
    await guestsLive.shows("Good morning, Ada.");
    const reads = async (one: typeof person) => await Promise.all(["/api/config", "/api/boot"].map(async (address) => JSON.stringify(await one.asks("GET", address))));
    expect((await reads(person)).filter((answer) => answer.includes("ada@new.example"))).not.toEqual([]);
    for (const seen of [guestsLive.everythingSeen, ...await reads(guest)]) expect(seen).not.toMatch(/ada@(?:example\.com|new\.example)/);
  });
});
