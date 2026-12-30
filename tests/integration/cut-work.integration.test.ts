import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });

const cuts = { "a crash": () => tako.isKilledAndStartsAgain(), "off and on": () => tako.isSwitchedOffAndOn() };

for (const [cut, isCut] of Object.entries(cuts)) {
  mappedTest("T-B3", ["B2.1", "B2.2", "B2.3"], async (step) => {
    const { person } = tako;
    const post = new PretendService("post", { send_mail: "changes", pay_rent: "changes" });
    await person.adds(post);
    const sent = (tool: string) => post.got.filter((one) => one.tool === tool).length;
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
    const ada = await person.makesBot("Ada", {
      "Pay the rent": async (turn) => {
        const answer = await turn.uses("pay_rent", { euros: 900 });
        return answer.includes("Done.") ? "The rent is paid." : "I can't pay the rent.";
      },
    });
    const sam = await person.makesBot("Sam", {
      "Open the garden": async (turn) => {
        await turn.uses("request_credential", { label: "Garden key", reason: "To open the garden", delivery: "file" });
        return "I need the key.";
      },
      "Continue the task that paused for it": async () => "The garden is open.",
    });

    await person.writes(mia, "Count the invoices");
    await person.writes(ben, "Write to Ann");
    await person.writes(ada, "Pay the rent");
    await person.writes(sam, "Open the garden");
    await person.saysYes(ben, await person.isAskedOnACard(ben));
    const oldCard = await person.isAskedOnACard(ada);
    await person.seesTheEndOfTheTurn(sam, "I need the key.");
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
      expect(sent("send_mail")).toBe(1);
      expect(letter.times).toBe(1);
    });
    await step("A question for a key still waits, once, and the key goes on with the work", async () => {
      expect((await person.chatWith(sam)).filter(({ secret }) => secret)).toHaveLength(1);
      await person.typesTheSecretOnTheCard(sam, "open sesame");
      await person.sees(sam, "The garden is open.");
    });
    await step("A step that waited for a yes is asked again, and a yes on the old card does not run it", async () => {
      await person.saysYes(ada, oldCard);
      await person.saysNo(ada, await person.isAskedOnACard(ada));
      await person.sees(ada, "I can't pay the rent.");
      expect(sent("pay_rent")).toBe(0);
    });
  }, cut);
}
