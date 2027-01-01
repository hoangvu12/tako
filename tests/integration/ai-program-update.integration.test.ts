import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { pretendNpmForThisFile } from "../base/pretend-npm.ts";
import { takoForThisFile } from "../base/tako.ts";

const npm = pretendNpmForThisFile();
const tako = takoForThisFile({ permissionMode: "full", installsFrom: npm });

mappedTest("T-J10", ["J8.1"], async (step) => {
  const { person } = tako;
  const version = async () => {
    const { instances } = await person.asks<{ instances: { instanceId: string; snapshot: { version?: string } }[] }>("GET", "/api/instances");
    return instances.find(({ instanceId }) => instanceId === "claude")!.snapshot.version;
  };
  const updates = () => person.asks("POST", "/api/instances/claude/claude-update", {});
  npm.offersClaude("2.1.355");
  await person.asks("POST", "/api/instances/claude/install", {});
  let greetings = 0;
  const mia = await person.makesBot("Mia", { "Good morning": async () => `Good morning, greeting ${greetings += 1}.` }, "program");
  const stillAnswers = async () => {
    expect(await version()).toContain("2.1.355");
    await person.writes(mia, "Good morning");
    await person.seesTheEndOfTheTurn(mia, `Good morning, greeting ${greetings + 1}.`);
  };
  await stillAnswers();

  await step("When the download breaks off half way, the version from before still answers", async () => {
    npm.offersClaude("2.1.356", "half way, then the line breaks");
    await expect(updates()).rejects.toThrow("Claude update failed");
    expect(npm.brokenOff).toBe(1);
    await stillAnswers();
  });
});
