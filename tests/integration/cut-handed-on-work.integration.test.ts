import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });

const cuts = { "a crash": () => tako.isKilledAndStartsAgain(), "off and on": () => tako.isSwitchedOffAndOn() };

for (const [cut, isCut] of Object.entries(cuts)) {
  mappedTest("T-B3", ["B2.4"], async (step) => {
    const { person } = tako;
    const chairs = new GetsStuck("counting the chairs");
    const kim = await person.makesBot("Kim", {
      "Count the chairs": async (turn) => {
        await chairs.theFirstTime();
        await turn.uses("message_bot", { bot: tom.id, message: "There are 40 chairs.", act: true });
        return "I told Tom.";
      },
    });
    const tom = await person.makesBot("Tom", {
      "Ask Kim about the chairs": async (turn) => {
        await turn.uses("message_bot", { bot: kim.id, message: "Count the chairs", act: true });
        return "I asked Kim.";
      },
      "There are 40 chairs.": async () => "Kim found 40 chairs.",
      "Is that all": async () => "That is all.",
    });

    await step("What another bot was asked for still comes back, once", async () => {
      await person.writes(tom, "Ask Kim about the chairs");
      await person.seesTheEndOfTheTurn(tom, "I asked Kim.");
      await chairs.isInTheMiddle();
      await isCut();
      await person.sees(tom, "Kim found 40 chairs.");
      await person.writes(tom, "Is that all");
      await person.sees(tom, "That is all.");
      expect(await person.hasHeard(tom, "Kim found 40 chairs.")).toHaveLength(1);
      expect(chairs.times).toBe(2);
    });
  }, cut);

  mappedTest("T-B3", ["C3.3"], async (step) => {
    const { person } = tako;
    const books = new GetsStuck("sorting the books");
    const rik = await person.makesBot("Rik", {
      "Have the books sorted": async (turn) => {
        await turn.uses("start_thread", { title: "Books", message: "Sort the books" });
        return "A thread sorts them.";
      },
      "Sort the books": async () => {
        await books.theFirstTime();
        return "All books stand.";
      },
      "The thread ended without a reply": async () => "The thread failed.",
      "All books stand.": async () => "The books are sorted.",
      "Is that all": async () => "That is all.",
    });

    await person.writes(rik, "Have the books sorted");
    await person.seesTheEndOfTheTurn(rik, "A thread sorts them.");
    await books.isInTheMiddle();
    await isCut();

    await step("A thread that was at work goes on, and its result comes back once", async () => {
      await person.sees(rik, "The books are sorted.");
      await person.writes(rik, "Is that all");
      await person.sees(rik, "That is all.");
      expect(await person.hasHeard(rik, "The books are sorted.")).toHaveLength(1);
      expect(books.times).toBe(2);
    });
  }, cut);
}
