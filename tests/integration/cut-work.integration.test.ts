import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });

const cuts = { "a crash": () => tako.isKilledAndStartsAgain(), "off and on": () => tako.isSwitchedOffAndOn() };

for (const [cut, isCut] of Object.entries(cuts)) {
  mappedTest("T-B3", ["B2.1", "B2.2"], async (step) => {
    const { person } = tako;
    const post = new PretendService("post", { send_mail: "changes" });
    await person.adds(post);
    const invoices = new GetsStuck("counting the invoices"), letter = new GetsStuck("the letter");
    const mia = await person.makesBot("Mia", {
      "Count the invoices": async () => {
        await invoices.theFirstTime();
        return "There are 12 invoices.";
      },
      "Is that all": async () => "That is all.",
    });
    const ben = await person.makesBot("Ben", {
      "Write to Ann": async (turn) => {
        await turn.uses("send_mail", { to: "ann@example.com", text: "Come on Friday" });
        await letter.theFirstTime();
        return "Ann knows.";
      },
      "Is that all": async () => "That is all.",
    });

    await person.writes(mia, "Count the invoices");
    await person.writes(ben, "Write to Ann");
    await person.saysYes(ben, await person.isAskedOnACard(ben));
    await invoices.isInTheMiddle();
    await letter.isInTheMiddle();
    await isCut();

    await step("Work that had sent nothing yet is done again, and its answer comes once", async () => {
      await person.sees(mia, "There are 12 invoices.");
      await person.writes(mia, "Is that all");
      await person.sees(mia, "That is all.");
      expect(await person.hasHeard(mia, "There are 12 invoices.")).toHaveLength(1);
      expect(invoices.times).toBe(2);
    });
    await step("What was already sent is not sent again, and the chat says what was done", async () => {
      await person.isTold(ben, "sent an email");
      await person.writes(ben, "Is that all");
      await person.sees(ben, "That is all.");
      expect(post.got).toHaveLength(1);
      expect(letter.times).toBe(1);
    });
  }, cut);
}
