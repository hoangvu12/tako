import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { GitFolder } from "../base/git-folder.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answer, Turn } from "../base/pretend-ai.ts";
import { PretendCodeHost } from "../base/pretend-code-host.ts";
import { takoForThisFile } from "../base/tako.ts";

const THE_NEXT_LOOK_AT_THE_COPIES_IS_WITHIN_MS = 16 * 60_000;
const tako = takoForThisFile({ permissionMode: "full", hasGit: true });
const placeOf = (turn: Turn) => new GitFolder(turn.worksIn);
const writes = (file: string, words: string, then: string): Answer => async (turn) => { placeOf(turn).writes(file, words); return then; };

mappedTest("T-C3", ["C2.1"], async (step) => {
  const { person } = tako;
  const shed = tako.hasAProject("shed"), pond = tako.hasAProject("pond");
  const mia = await person.makesBot("Mia", {
    "Note the rakes": writes("rakes.txt", "Two rakes", "The rakes are noted."),
    "Note the fish": writes("fish.txt", "Nine fish", "The fish are noted."),
    "Rewrite the readme": async (turn) => {
      await turn.uses("start_thread", { title: "Readme", message: "Say it is a new pond", project: pond.path, isolation: "worktree" });
      return "A thread rewrites it.";
    },
    "Say it is a new pond": writes("readme.txt", "The new pond.", "It says so."),
    "finished": async () => "The readme is rewritten.",
  }, "program");
  await person.choosesTheFolderOf(mia, shed);
  await person.writes(mia, "Note the rakes");
  await person.seesTheEndOfTheTurn(mia, "The rakes are noted.");
  expect(shed.reads("rakes.txt")).toBe("Two rakes");

  await step("In a new chat the files land in the folder that is chosen now, and not in the one before", async () => {
    await person.choosesTheFolderOf(mia, pond);
    const chat = await person.opensANewChatWith(mia);
    await person.writes(chat, "Note the fish");
    await person.seesTheEndOfTheTurn(chat, "The fish are noted.");
    expect(pond.reads("fish.txt")).toBe("Nine fish");
    expect(shed.reads("fish.txt")).toBeUndefined();
  });
  await step("What a thread changes in a copy of its own leaves the project's files as they were", async () => {
    await person.writes(mia, "Rewrite the readme");
    await person.sees(mia, "The readme is rewritten.");
    expect((await person.threadOf(mia, "Readme")).folder.reads("readme.txt")).toBe("The new pond.");
    expect(pond.reads("readme.txt")).toBe("The old garden.");
    expect(pond.git("status", "--porcelain")).toBe("?? fish.txt");
  });
});

mappedTest("T-C3", ["C7.1"], async (step) => {
  const { person } = tako;
  const host = new PretendCodeHost("orchard"), address = await host.opens();
  const starts = (title: string, message: string): Answer => async (turn) => {
    await turn.uses("start_thread", { title, message, project: address });
    return `A thread sees to it: ${title}.`;
  };
  const mia = await person.makesBot("Mia", {
    "Count the apples": starts("Apples", "Write down the apples"),
    "Write down the apples": writes("apples.txt", "Forty apples", "Forty."),
    "Count the pears": starts("Pears", "Write down the pears"),
    "Write down the pears": writes("pears.txt", "Six pears", "Six."),
    "finished": async () => "It is counted.",
  }, "program");

  await step("Work in a repository that isn't on the computer is done in a folder it is fetched into", async () => {
    await person.writes(mia, "Count the apples");
    await person.seesTheEndOfTheTurn(mia, "It is counted.");
    const { folder } = await person.threadOf(mia, "Apples");
    expect(folder.reads("readme.txt")).toBe("The old garden.");
    expect(folder.reads("apples.txt")).toBe("Forty apples");
    expect(host.timesFetched).toBe(1);
  });
  await step("The next work goes into the same folder, and nothing is fetched again", async () => {
    await person.writes(mia, "Count the pears");
    await person.sees(mia, "It is counted.", 2);
    const { folder } = await person.threadOf(mia, "Pears");
    expect(folder.reads("pears.txt")).toBe("Six pears");
    expect(folder.reads("apples.txt")).toBe("Forty apples");
    expect(host.timesFetched).toBe(1);
  });
  await step("The project removed, its folder, its files and its chats all stay", async () => {
    const thread = await person.threadOf(mia, "Apples");
    const { id } = (await person.projects()).find(({ name }) => name === "orchard")!;
    await person.asks("DELETE", `/api/projects/${id}`);
    expect((await person.projects()).map(({ name }) => name)).not.toContain("orchard");
    expect(thread.folder.reads("apples.txt")).toBe("Forty apples");
    expect(thread.folder.reads("pears.txt")).toBe("Six pears");
    expect(await person.hasHeard(await person.threadOf(mia, "Apples"), "Forty.")).toHaveLength(1);
    expect(await person.hasHeard(await person.threadOf(mia, "Pears"), "Six.")).toHaveLength(1);
  });
});

mappedTest("T-C3", ["C8.1"], async (step) => {
  const { person, clock } = tako;
  const farm = tako.hasAProject("farm"), digging = new GetsStuck("the digging of the well");
  const builds = (turn: Turn, file: string) => { placeOf(turn).writes(file, "It stands."); placeOf(turn).commits(); };
  const starts = (title: string, message: string) => ({ title, message, project: farm.path, isolation: "worktree" });
  const mia = await person.makesBot("Mia", {
    "Build all four": async (turn) => {
      await turn.uses("start_thread", starts("Well", "Dig the well"));
      await turn.uses("start_thread", starts("Gate", "Paint the gate"));
      await turn.uses("start_thread", starts("Barn", "Raise the barn"));
      await turn.uses("start_thread", starts("Fence", "Set the fence"));
      return "Four threads are at it.";
    },
    "Dig the well": async (turn) => { builds(turn, "well.txt"); await digging.theFirstTime(); return "Dug."; },
    "Paint the gate": async (turn) => {
      builds(turn, "gate.txt");
      return await turn.uses("ask_user", { question: "Which colour?", choices: ["Red", "Green"] });
    },
    "Raise the barn": async (turn) => { builds(turn, "barn.txt"); placeOf(turn).writes("straw.txt", "Straw"); return "Raised."; },
    "Set the fence": async (turn) => { builds(turn, "fence.txt"); return "Set."; },
    "Is the fence still there": async (turn) => placeOf(turn).reads("fence.txt") ?? "It is gone.",
    "finished": async () => "One is done.",
  }, "program");
  await person.writes(mia, "Build all four");
  const [well, gate, barn, fence] = [await person.threadOf(mia, "Well"), await person.threadOf(mia, "Gate"), await person.threadOf(mia, "Barn"), await person.threadOf(mia, "Fence")];
  await digging.isInTheMiddle();
  await person.isAskedOnACard(gate);
  await person.seesTheEndOfTheTurn(barn, "Raised.");
  await person.seesTheEndOfTheTurn(fence, "Set.");
  const [branch, commit] = [fence.folder.git("branch", "--show-current"), fence.folder.git("rev-parse", "HEAD")];
  for (const { folder } of [well, gate, barn, fence]) farm.merges(folder.git("branch", "--show-current"));

  await step("Tako clears the finished copy by itself, and not one whose thread works or waits, or that holds a change without a commit", async () => {
    const { id } = (await person.projects()).find(({ name }) => name === "farm")!;
    await person.asks("PATCH", `/api/projects/${id}`, { clearing: "own", clearingRules: { merged: true } });
    await clock.goesOnTo(clock.now() + THE_NEXT_LOOK_AT_THE_COPIES_IS_WITHIN_MS, { mayCallsStayOpen: true });
    await person.findsOut("the finished copy is gone", async () => expect(fence.folder.isThere).toBe(false));
    expect([well, gate, barn].map(({ folder }) => folder.isThere)).toEqual([true, true, true]);
    expect(barn.folder.reads("straw.txt")).toBe("Straw");
  });
  await step("The commit of the cleared copy is not lost, and writing to the thread brings the copy back", async () => {
    expect(farm.git("rev-parse", branch)).toBe(commit);
    await person.writesMeanwhile(fence, "Is the fence still there?");
    await person.sees(fence, "It stands.");
    expect(fence.folder.git("branch", "--show-current")).toBe(branch);
  });
});
