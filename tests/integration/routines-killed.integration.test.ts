import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const timeZone = "UTC", DAY = "2030-05-06T";
const at = (time: string) => Date.parse(`${DAY}${time}Z`);
const tako = takoForThisFile({ permissionMode: "full", startsAt: at("07:59") });

mappedTest("T-F2", ["F1.3"], async (step) => {
  const { person, clock } = tako;
  const post = new PretendService("post", { send_mail: "changes" });
  await person.adds(post);
  const mia = await person.makesBot("Mia", {
    "Send the invitation": async (turn) => {
      await turn.uses("send_mail", { to: "ann@example.com", text: "Come on Friday" });
      return "The invitation is sent.";
    },
    "Speak of the news": async () => "The news is good.",
  });
  await person.makesRoutine(mia, "invitation", "Send the invitation", { day: "8:00", timeZone });
  await person.makesRoutine(mia, "news", "Speak of the news", { day: "8:01", timeZone });
  post.holdsItsNextAnswer();
  await clock.goesOnTo(at("08:00"));
  await post.getsOne();
  await tako.isKilledAndStartsAgain();

  await step("What it had already sent is not sent again", async () => {
    await clock.goesOnTo(at("08:01"));
    await person.sees(mia, "The news is good.");
    expect(post.got).toEqual([{ tool: "send_mail", input: { to: "ann@example.com", text: "Come on Friday" } }]);
    expect(await person.runsOf("invitation")).toEqual(["failed"]);
  });
});
