import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers, Turn } from "../base/pretend-ai.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full", botsHaveABrowser: "one for all" });

mappedTest("T-M1", ["M1.1"], async (step) => {
  const { person } = tako;
  const hall = new PretendWebsite("hall", {
    "/": () => `<title>Rooms</title><form method="post" action="/booked"><label>Name <input name="name"></label><label>Room <select name="room"><option>Blue<option>Green</select></label><button>Book</button></form>`,
    "/booked": ({ form }) => `<title>Booked</title><h1>The ${form.room} room is yours, ${form.name}</h1><p>Your number is 4711</p><a href="/">Back</a>`,
  });
  await hall.opens();
  const ida = await person.makesBot("Ida", {
    "Book the green room": async (turn) => {
      const said = await turn.uses("control", { steps: [
        { do: "open", url: hall.address("/") }, { do: "type", name: "Name", text: "Ada" }, { do: "choose", name: "Room", text: "Green" }, { do: "press", name: "Book" },
      ] });
      return /Your number is \d+/.exec(said)?.[0] ?? "I can't tell the number.";
    },
  });

  await step("A bot fills in a form on a website, sends it, and reads the result", async () => {
    await person.writes(ida, "Book the green room");
    await person.seesTheEndOfTheTurn(ida, "Your number is 4711");
    expect(hall.got.map(({ form }) => form)).toEqual([{ name: "Ada", room: "Green" }]);
  });
});

const resultIn = (said: string) => /Parcel to \w+ by \w+/.exec(said)?.[0] ?? said;
const fromMemory = (turn: Turn, city: string) => turn.uses("control", { job: { name: "book-a-parcel", fill: { city } } });

async function aBotBooksAParcel(name: string, others: Answers) {
  const { person } = tako, added = { now: "" };
  const office = new PretendWebsite("office", {
    "/": () => `<title>Parcels</title><form method="post" action="/booked"><label>City <input name="city"></label><input type="hidden" name="how" value="by post"><button>Send</button></form>${added.now}`,
    "/booked": ({ form }) => `<title>Booked</title><h1>Parcel to ${form.city} ${form.how}</h1><a href="/">Back</a>`,
  });
  await office.opens();
  const bot = await person.makesBot(name, {
    "Book a parcel to Oslo": async (turn) => resultIn(await turn.uses("control", {
      steps: [{ do: "open", url: office.address("/") }, { do: "type", name: "City", text: "Oslo" }, { do: "press", name: "Send" }],
      learn: { title: "Book a parcel", lists: 1, changes: { city: "Oslo" }, always: [] },
    })),
    ...others,
  });
  const books = async (city: string, how: string) => {
    await person.writes(bot, `Book a parcel to ${city}`);
    await person.seesTheEndOfTheTurn(bot, `Parcel to ${city} ${how}`);
  };
  await books("Oslo", "by post");
  return { books, added, booked: () => office.got.map(({ form }) => form) };
}

mappedTest("T-E4", ["E4.1-again"], async (step) => {
  const { books, booked } = await aBotBooksAParcel("Mia", {
    "Book a parcel to Rome": async (turn) => resultIn(await fromMemory(turn, "Rome")),
    "Book a parcel to Bern": async (turn) => resultIn(await fromMemory(turn, "Bern")),
  });

  await step("A job done twice on a website is done a third time from memory, with the right result", async () => {
    for (const city of ["Rome", "Bern"]) await books(city, "by post");
    expect(booked()).toEqual(["Oslo", "Rome", "Bern"].map((city) => ({ city, how: "by post" })));
  });
});

mappedTest("T-E4", ["E4.1-changed"], async (step) => {
  const { books, booked, added } = await aBotBooksAParcel("Kim", {
    "Book a parcel to Lima": async (turn) => {
      const said = await fromMemory(turn, "Lima");
      return said.includes("The job stopped") ? resultIn(await turn.uses("control", { steps: [{ do: "press", name: "By ship" }, { do: "type", name: "City", text: "Lima" }, { do: "press", name: "Send" }] })) : said;
    },
  });

  await step("When the page has changed, the job stops before it presses anything wrong, and the bot goes on by itself", async () => {
    added.now = `<dialog open><p>Parcels by post take a month now. Go on?</p><button onclick="document.forms[0].how.value='by ship';this.parentElement.close()">By ship</button></dialog>`;
    await books("Lima", "by ship");
    expect(booked()).toEqual([{ city: "Oslo", how: "by post" }, { city: "Lima", how: "by ship" }]);
  });
});
