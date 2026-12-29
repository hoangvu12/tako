import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { bots, here, there, home, git, commit, repository, projectsOn, projectsOnTwoComputers } from "./testing/projects-on-two-computers.ts";
import { soon } from "./testing/scripted-bots.ts";

projectsOnTwoComputers();

async function sendJob(name: string, project: string, isolation: "shared" | "worktree") {
  const key = name.toUpperCase(), desk = await bots.bot(here, `${name} Desk`), press = await bots.bot(there, `${name} Press`);
  await soon(async () => ((await bots.api(here, "GET", "bots?messages=0")).body.bots as Array<{ id: string; deviceOffline?: boolean }>).some((one) => one.id === press.id && one.deviceOffline === false)).toEqual(true);
  bots.script(desk,
    { key: `${key}-go`, match: [`${key}-GO`], steps: [{ arguments: { bot_ids: [press.id], title: name, message: `${key}-JOB: fix it`, project, isolation } }], reply: "Asked." },
    { key: `${key}-read`, match: ["Read it with assignment_status"], repeat: true, reply: "Read it." });
  bots.script(press,
    { key: `${key}-job`, match: [`${key}-JOB`], steps: [{ tool: "start_thread", arguments: { title: `${name} part`, message: `${key}-PART: do it` } }], reply: "I've started a subagent." },
    { key: `${key}-part`, match: [`${key}-PART`], repeat: true, readyFile: bots.gate(`${key}-runs`), gateFile: bots.gate(key), reply: "Fixed." },
    { key: `${key}-done`, match: [`#${name} part finished`], reply: `${name} is fixed.` });
  await bots.say(desk, `${key}-GO`);
  await bots.reached(`${key}-runs`);
  const worker = (await bots.tasks(press)).find((task) => task.title === `${name} part`)!;
  return { desk, press, worker, finish: async () => {
    bots.open(key);
    await soon(() => bots.answers(desk).length).toEqual(1);
    return bots.answers(desk)[0]!;
  } };
}

it("puts the project where the other bot works, and brings the fix from its own worktree back with the job's answer", async () => {
  const brook = repository("brook"), copy = join(home(there), "brook");
  writeFileSync(join(brook, ".env"), "KEY=1\n");
  const { desk, press, worker, finish } = await sendJob("Brook", brook, "worktree");
  expect(worker.cwd).not.toBe(copy);
  expect(readFileSync(join(worker.cwd!, "app.txt"), "utf8")).toBe("one\n");
  expect(bots.prompt("BROOK-job")).toContain("never travel: .env");
  const [project] = (await projectsOn(here)).filter((one) => one.name === "brook");
  await soon(async () => (await bots.tasks(press)).find((task) => task.threadId === worker.threadId)?.project).toEqual(project!.id);
  const fixed = commit(worker.cwd!, "app.txt", "fixed\n"), branch = git(worker.cwd!, "branch", "--show-current");
  const answer = await finish();
  expect(answer).toContain("Brook is fixed.");
  expect(answer).toContain(`on the branch ${branch} in ${brook}`);
  expect(git(brook, "rev-parse", branch)).toBe(fixed);
  expect(git(copy, "status", "--porcelain")).toBe("");
  expect(bots.unplanned(desk, press)).toEqual([]);
}, 120_000);

it("starts the job on the other computer once the project gets through, and starts it once", async () => {
  const fern = repository("fern");
  let tries = 0;
  const mend = bots.wires[0]!.answerInstead(({ route }) => route === "carried-file" && ++tries > 0, { status: 502, error: "The link broke." });
  const sent = sendJob("Fern", fern, "shared");
  await soon(() => tries > 0).toEqual(true);
  expect(bots.ran("FERN-job")).toBe(0);
  mend();
  const { worker, finish } = await sent;
  expect(worker.cwd).toBe(join(home(there), "fern"));
  expect(await finish()).toContain("Fern is fixed.");
  expect(bots.ran("FERN-job")).toBe(1);
}, 120_000);

it("starts from the commit the asking thread stands on, and names each job's own branch also when the worktree is gone", async () => {
  const pine = repository("pine"), copy = join(home(there), "pine"), aside = join(home(here), "pine-aside");
  git(pine, "worktree", "add", "-qb", "aside", aside);
  const asked = commit(aside, "app.txt", "aside\n");
  const left = await sendJob("Pine", aside, "worktree"), right = await sendJob("Pine two", aside, "worktree");
  expect(git(left.worker.cwd!, "rev-parse", "HEAD")).toBe(asked);
  commit(left.worker.cwd!, "left.txt", "left\n");
  commit(right.worker.cwd!, "right.txt", "right\n");
  const [leftBranch, rightBranch] = [left, right].map(({ worker }) => git(worker.cwd!, "branch", "--show-current")) as [string, string];
  git(copy, "worktree", "remove", "--force", left.worker.cwd!);
  const first = await left.finish(), second = await right.finish();
  expect(first).toContain(`on the branch ${leftBranch} in ${pine}`);
  expect(second).toContain(`on the branch ${rightBranch} in ${pine}`);
}, 120_000);

it("starts a job once and brings its commits once when the answers of the link are lost", async () => {
  const moss = repository("moss");
  const lost = { status: 502, error: "The link broke." }, route = (name: string) => ({ route: asked }: { route: string }) => asked === name;
  const opened = bots.wires[1]!.replaceAnswer(route("bot-job-open"), lost);
  const sent = sendJob("Moss", moss, "worktree");
  await soon(() => bots.ran("MOSS-job")).toEqual(1);
  opened();
  const { worker, finish } = await sent;
  commit(worker.cwd!, "app.txt", "fixed\n");
  const back = bots.wires[1]!.replaceAnswer(route("branches-back"), lost);
  setTimeout(back, 3_000);
  expect(await finish()).toContain(`in ${moss}`);
  expect(bots.ran("MOSS-job")).toBe(1);
}, 120_000);

it("tells a shared job where the asking thread's code is when that travelled with the first copy", async () => {
  const sage = repository("sage"), aside = join(home(here), "sage-aside");
  git(sage, "worktree", "add", "-qb", "aside", aside);
  commit(aside, "app.txt", "aside\n");
  const { finish } = await sendJob("Sage", aside, "shared");
  expect(bots.prompt("SAGE-job")).toContain("is on the branch aside there; the folder itself is on main");
  await finish();
}, 120_000);

it("names only a job's own branch after the other computer restarted between two answers", async () => {
  const rush = repository("rush");
  const left = await sendJob("Rush", rush, "worktree"), right = await sendJob("Rush two", rush, "worktree");
  const [leftBranch, rightBranch] = [left, right].map(({ worker }) => {
    commit(worker.cwd!, "app.txt", `${worker.title}\n`);
    return git(worker.cwd!, "branch", "--show-current");
  }) as [string, string];
  expect(await left.finish()).toContain(leftBranch);
  await there.stop();
  await there.start();
  const answer = await right.finish();
  expect(answer).toContain(rightBranch);
  expect(answer).not.toContain(leftBranch);
}, 120_000);
