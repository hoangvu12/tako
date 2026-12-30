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
    let job = "";
    const kim = await person.makesBot("Kim", {
      "Count the chairs": async () => {
        await chairs.theFirstTime();
        return "40 chairs.";
      },
    });
    const tom = await person.makesBot("Tom", {
      "Ask Kim about the chairs": async (turn) => {
        const receipt = await turn.uses("coordinate_bots", { bot_ids: [kim.id], title: "Chairs", message: "Count the chairs" });
        job = /as job ([\w-]+)/.exec(receipt)![1]!;
        return "I asked Kim.";
      },
      "Check their results as usual": async () => "I wait for Kim.",
      " finished job ": async (turn) => (await turn.uses("assignment_status", { id: job })).includes("40 chairs.") ? "Kim found 40 chairs." : "I can't read what Kim found.",
      "Is that all": async () => "That is all.",
    });

    await person.writes(tom, "Ask Kim about the chairs");
    await person.seesTheEndOfTheTurn(tom, "I asked Kim.");
    await chairs.isInTheMiddle();
    await isCut();

    await step("What another bot was asked for still comes back, once", async () => {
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
