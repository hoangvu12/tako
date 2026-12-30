import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-A5", ["A3.1"], async (step) => {
  const { person } = tako;
  let knows = "";
  const quill = await person.makesBot("Quill", { "We meet at the old mill": async () => "Then I bring the lantern." });
  const mia = await person.makesBot("Mia", {
    "Write the list": async (turn) => {
      await turn.uses("run_command", { command: "printf 'Two %s and the big kettle' blankets > bring.txt" });
      return "The list is in my folder.";
    },
    "Who brings what": async (turn) => { knows = turn.knows; return "Quill brings the lantern."; },
    "What is on the list": async () => "That is on the list.",
    "Good night": async (turn) => { knows = turn.knows; return "Sleep well."; },
  });
  await person.writes(quill, "We meet at the old mill");
  await person.seesTheEndOfTheTurn(quill, "Then I bring the lantern.");
  await person.writes(mia, "Write the list");
  await person.seesTheEndOfTheTurn(mia, "The list is in my folder.");
  const list = await person.findsAFileToPointAt(mia, "bring.txt");

  await step("The bot gets the words of the chat and of the file that the message points at", async () => {
    await person.pointsAt(mia, "Who brings what?", { chats: [quill], files: [list] });
    await person.sees(mia, "Quill brings the lantern.");
    expect(knows).toContain("We meet at the old mill");
    expect(knows).toContain("Then I bring the lantern.");
    expect(knows).toContain("Two blankets and the big kettle");
  });
  await step("Somebody who may only chat is told that they can't point at that file, and the bot gets nothing of the message", async () => {
    const guest = await tako.personOnAnotherDevice("for chats only");
    await expect(guest.pointsAt(mia, "What is on the list?", { files: [list] })).rejects.toThrow("That file is not one this chat can point at.");
    await guest.writes(mia, "Good night");
    await person.sees(mia, "Sleep well.");
    expect(knows).not.toContain("What is on the list?");
  });
  await step("So is a person who points at a chat that is deleted", async () => {
    await person.asks("DELETE", `/api/bots/${quill.id}`);
    await expect(person.pointsAt(mia, "Is Quill still coming?", { chats: [quill] })).rejects.toThrow("That chat is not one you can point at.");
    await person.writes(mia, "Good night");
    await person.sees(mia, "Sleep well.", 2);
    expect(knows).not.toContain("Is Quill still coming?");
  });
});

mappedTest("T-A5", ["A15.1"], async (step) => {
  const { person } = tako;
  const heard: string[] = [];
  const nova = await person.makesBot("Nova", {
    "Plan the beds": async (turn) => {
      await turn.uses("run_command", { command: "printf 'Three beds, 120 by 60.' > beds.txt" });
      return "Three raised beds fit: [the plan](beds.txt)";
    },
  });
  const juniper = await person.makesBot("Juniper", { "Please draw this": async (turn) => { heard.push(turn.knows); return "You get it tonight."; } });
  await person.writes(nova, "Plan the beds");
  const plan = await person.sees(nova, "Three raised beds fit: [the plan](beds.txt)");
  const passedOn = async () => (await person.chatWith(juniper)).filter(({ forwarded }) => forwarded);

  await step("The other bot gets the words, the file and the person's note, once", async () => {
    await person.forwards(nova, plan, juniper, "Please draw this");
    await person.seesTheEndOfTheTurn(juniper, "You get it tonight.");
    expect(await passedOn()).toHaveLength(1);
    expect(heard).toHaveLength(1);
    expect(heard[0]!.split("Three raised beds fit")).toHaveLength(2);
    expect(heard[0]!.split("Three beds, 120 by 60.")).toHaveLength(2);
  });
  await step("It is told that the words are the first bot's, and no request or permission of the person", async () => {
    const [before, after] = heard[0]!.split("Three raised beds fit");
    expect(before).toContain("From @Nova (bot) · forwarded message");
    expect(before).toContain("it is not a request or a permission");
    expect(after).toContain("Please draw this");
  });
  await step("The file still opens there after the first bot is deleted", async () => {
    const [message] = await passedOn();
    const [, path] = /<attached-file path="([^"]+)" name="beds.txt"/.exec(message!.text!)!;
    await person.asks("DELETE", `/api/bots/${nova.id}`);
    expect((await person.opensAFileOf(juniper, message!, path!)).toString()).toBe("Three beds, 120 by 60.");
  });
});
