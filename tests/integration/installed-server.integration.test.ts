import { expect } from "vite-plus/test";
import { theInstalledPackage } from "../base/installed-package.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisTest } from "../base/tako.ts";

const WORKS_WITHOUT_END = "setInterval(() => {}, 1000)";

mappedTest("T-S7", ["S5.1"], async (step) => {
  const tako = takoForThisTest({ permissionMode: "full", installed: theInstalledPackage() });

  await step("The installed server package starts in an empty home and shows its page", async () => {
    await tako.startsInAnEmptyHome();
    const page = await fetch(`${tako.address}/pair`);
    const script = /<script type="module"[^>]* src="([^"]+)"/.exec(await page.text())?.[1];
    expect(script, "the page names its program").toBeDefined();
    const program = await fetch(new URL(script!, tako.address));
    expect(program.headers.get("content-type")).toContain("javascript");
  });

  await step("A browser is paired with the code that was printed, and a bot answers", async () => {
    await tako.pairsABrowserWithThePrintedCode();
    const mia = await tako.person.makesBot("Mia", { "Good morning": async () => "Good morning, Ada." });
    await tako.person.writes(mia, "Good morning");
    await tako.person.sees(mia, "Good morning, Ada.");
  });

  await step("Stopped in the middle of a bot's command, it ends that too and leaves nothing of its own running", async () => {
    const bo = await tako.person.makesBot("Bo", { "Watch the door": async (turn) => await turn.uses("run_command", { command: `node -e '${WORKS_WITHOUT_END}' & wait` }) });
    await tako.person.writes(bo, "Watch the door");
    await tako.runs(`node -e ${WORKS_WITHOUT_END}`);
    await tako.isSwitchedOff();
    expect(tako.leftRunning).toEqual([]);
    expect(await tako.portsInUse()).toEqual([]);
  });
});
