import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });

const cuts = { "a crash": () => tako.isKilledAndStartsAgain(), "off and on": () => tako.isSwitchedOffAndOn() };

for (const [cut, isCut] of Object.entries(cuts)) {
  mappedTest("T-B3", ["B2.3"], async (step) => {
    const { person } = tako;
    const bank = new PretendService("bank", { pay_rent: "changes" });
    await person.adds(bank);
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

    await person.writes(ada, "Pay the rent");
    await person.writes(sam, "Open the garden");
    const oldCard = await person.isAskedOnACard(ada);
    await person.seesTheEndOfTheTurn(sam, "I need the key.");
    await isCut();

    await step("A question for a key still waits, once, and the key goes on with the work", async () => {
      expect((await person.chatWith(sam)).filter(({ secret }) => secret)).toHaveLength(1);
      await person.typesTheSecretOnTheCard(sam, "open sesame");
      await person.sees(sam, "The garden is open.");
    });
    await step("A step that waited for a yes is asked again, and a yes on the old card does not run it", async () => {
      await person.saysYes(ada, oldCard);
      await person.saysNo(ada, await person.isAskedOnACard(ada));
      await person.sees(ada, "I can't pay the rent.");
      expect(bank.got).toEqual([]);
    });
  }, cut);
}
