import { randomBytes } from "node:crypto";
import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { GitFolder } from "../base/git-folder.ts";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answer } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const KILOBYTE = 1_024, THE_ATTIC = "computer-2";
const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network, hasGit: true });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network, hasGit: true });

const startsThere = (title: string, message: string, project?: GitFolder): Answer => async (turn) => {
  const said = await turn.uses("start_thread", { title, message, device: THE_ATTIC, ...(project ? { project: project.path } : {}) });
  return said.includes("Couldn't start") ? "It could not be sent." : `${title} is under way.`;
};
const resultsIn = async (bot: Parameters<typeof desk.person.chatWith>[0], words: string) => (await desk.person.chatWith(bot)).filter(({ role, text }) => role === "user" && text?.includes(words));

mappedTest("T-N5", ["N4.1"], async (step) => {
  const { person } = desk, paint = new GetsStuck("painting the boat");
  await person.seesAnotherComputer();
  await attic.person.looksAtTheModelsOf("claude");
  const mia = await person.makesBot("Mia", {
    "Have the boat painted": startsThere("Boat", "Paint the boat"),
    "Paint the boat": async () => {
      await paint.theFirstTime();
      return "The boat is blue.";
    },
    "The boat is blue": async () => "Your boat is blue now.",
    "Is that all": async () => "That is all.",
  }, "program");

  await step("Work started on another computer is done there, and its result comes back once, also when that computer was off in between", async () => {
    await person.writes(mia, "Have the boat painted");
    await person.seesTheEndOfTheTurn(mia, "Boat is under way.");
    await paint.isInTheMiddle();
    await attic.isSwitchedOffAndOn();
    await person.seesTheEndOfTheTurn(mia, "Your boat is blue now.");
    await person.writes(mia, "Is that all");
    await person.sees(mia, "That is all.");
    expect(await resultsIn(mia, "The boat is blue.")).toHaveLength(1);
    expect(paint.times).toBe(2);
  });
});

mappedTest("T-N5", ["N4.2"], async (step) => {
  const { person } = desk, pond = desk.hasAProject("pond");
  let workedIn = pond;
  await person.seesAnotherComputer();
  const ben = await person.makesBot("Ben", {
    "Have the fish counted": startsThere("Fish", "Count the fish", pond),
    "Count the fish": async (turn) => {
      workedIn = new GitFolder(turn.worksIn);
      workedIn.git("switch", "-qc", "count");
      workedIn.writes("fish.txt", "Nine fish");
      workedIn.writes("readme.txt", "The pond with fish.");
      workedIn.commits();
      return "Nine fish.";
    },
    "Nine fish": async () => "There are nine fish.",
  }, "program");
  pond.writes("readme.txt", "The garden, half rewritten.");

  await step("A project that isn't on the other computer is sent there for the work, and the fix comes back once with the answer, as a branch", async () => {
    await person.writes(ben, "Have the fish counted");
    await person.seesTheEndOfTheTurn(ben, "There are nine fish.");
    expect(await resultsIn(ben, "Nine fish.")).toHaveLength(1);
    expect(workedIn.path).not.toBe(pond.path);
    expect(pond.git("show", "count:fish.txt")).toBe("Nine fish");
  });
  await step("Nothing is overwritten on either side", async () => {
    expect(pond.reads("readme.txt")).toBe("The garden, half rewritten.");
    expect(pond.git("branch", "--show-current")).toBe("main");
    expect(workedIn.git("show", "main:readme.txt")).toBe("The old garden.");
  });
});

mappedTest("T-N5", ["N4.2-cut"], async (step) => {
  const { person } = desk, orchard = desk.hasAProject("orchard");
  orchard.writes("map.txt", randomBytes(400 * KILOBYTE).toString("base64"));
  orchard.writes("name.txt", "The orchard behind the mill");
  orchard.commits();
  await person.seesAnotherComputer();
  const kim = await person.makesBot("Kim", {
    "Have the trees counted": startsThere("Trees", "Count the trees", orchard),
    "Count the trees": async (turn) => new GitFolder(turn.worksIn).reads("name.txt") === "The orchard behind the mill" ? "Six trees." : "There is no orchard.",
    "Six trees": async () => "There are six trees.",
  }, "program");

  await step("When the line breaks while a project is sent, nothing half stays there, and the next try works", async () => {
    network.line.stopsAfter(100 * KILOBYTE);
    await person.writes(kim, "Have the trees counted");
    await network.line.isInTheMiddle();
    network.line.isCut();
    await person.seesTheEndOfTheTurn(kim, "It could not be sent.");
    network.line.isMended();
    expect(attic.hasAFolderCalled("orchard")).toBe(false);
    await person.seesAnotherComputer();
    await person.writes(kim, "Have the trees counted");
    await person.seesTheEndOfTheTurn(kim, "There are six trees.");
  });
});
