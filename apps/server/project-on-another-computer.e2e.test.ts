import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { bots, here, there, home, git, commit, reachesHost, repository, onHost, startThere, threadIn, placeOf, folderThere, projectsOn, answersIn, finish, projectsOnTwoComputers } from "./testing/projects-on-two-computers.ts";
import { soon } from "./testing/scripted-bots.ts";

projectsOnTwoComputers();

it("clones a project that is missing there, works in it, and leaves its code to the host", async () => {
  const bot = await bots.bot(here, "Cloner"), shop = repository("shop");
  onHost(shop);
  reachesHost(there);
  const told = await startThere(bot, "Shop", shop), threadId = threadIn(told), copy = join(home(there), "shop");
  expect(readFileSync(join(copy, "app.txt"), "utf8")).toBe("one\n");
  expect(folderThere(threadId)).toBe(copy);
  const [project] = (await projectsOn(here)).filter((one) => one.name === "shop");
  expect(project!.copies.map(({ path }) => path).sort()).toEqual([copy, shop].sort());
  await soon(async () => (await placeOf(here, threadId))?.project).toEqual(project!.id);
  git(copy, "switch", "-qc", "fix");
  commit(copy, "app.txt", "fixed\n");
  const answer = await finish(bot, "Shop");
  expect(answer).toContain("Not pushed, so only on server-a: the branch fix.");
  expect(answer).not.toContain("on this computer now");
  expect(git(shop, "branch", "--format=%(refname:short)")).toBe("main");
}, 120_000);

it("sends a project without a host as a file, brings the fix back as a branch, and sends what is new the next time", async () => {
  const bot = await bots.bot(here, "Sender"), notes = repository("notes"), copy = join(home(there), "notes");
  writeFileSync(join(notes, ".env"), "KEY=1\n");
  writeFileSync(join(notes, "app.txt"), "not committed\n");
  const told = await startThere(bot, "Notes", notes);
  expect(told).toContain("not committed yet stayed on desktop-d");
  expect(told).toContain("never travel: .env");
  expect(readFileSync(join(copy, "app.txt"), "utf8")).toBe("one\n");
  expect(existsSync(join(copy, ".env"))).toBe(false);
  git(copy, "switch", "-qc", "fix");
  const fixed = commit(copy, "fix.txt", "fixed\n");
  git(copy, "switch", "-q", "main");
  expect(await finish(bot, "Notes")).toContain(`on the branch fix in ${notes}`);
  expect(git(notes, "rev-parse", "fix")).toBe(fixed);
  expect(readFileSync(join(notes, "app.txt"), "utf8")).toBe("not committed\n");

  git(notes, "checkout", "-q", "--", "app.txt");
  git(notes, "merge", "-q", "fix");
  const newest = commit(notes, "app.txt", "two\n");
  await startThere(bot, "Again", "notes");
  expect(git(copy, "rev-parse", "HEAD")).toBe(newest);
  expect(readFileSync(join(copy, "app.txt"), "utf8")).toBe("two\n");
  await finish(bot, "Again");
}, 180_000);

it("sends the project when only this computer reaches its host", async () => {
  writeFileSync(join(home(there), ".gitconfig"), "");
  const bot = await bots.bot(here, "Bridge"), depot = repository("depot"), copy = join(home(there), "depot");
  onHost(depot);
  await startThere(bot, "Depot", depot);
  expect(git(copy, "config", "remote.origin.url")).toBe("https://git.example.invalid/acme/depot.git");
  git(copy, "switch", "-qc", "fix");
  const fixed = commit(copy, "app.txt", "fixed\n");
  expect(await finish(bot, "Depot")).toContain("on the branch fix");
  expect(git(depot, "rev-parse", "fix")).toBe(fixed);
}, 120_000);

it("starts nothing and leaves nothing there when the link breaks on the way, and works the next time", async () => {
  const bot = await bots.bot(here, "Breaker"), atlas = repository("atlas");
  const mend = bots.wires[0]!.answerInstead(({ route }) => route === "carried-file", { status: 502, error: "The link broke." });
  const told = await startThere(bot, "Atlas", atlas);
  mend();
  expect(told).toContain("Couldn't start that thread: atlas could not be put on server-a");
  expect(readdirSync(home(there)).filter((name) => name.startsWith("atlas"))).toEqual([]);
  expect((await projectsOn(here)).find((one) => one.name === "atlas")!.copies).toHaveLength(1);
  await startThere(bot, "Atlas again", "atlas");
  expect(existsSync(join(home(there), "atlas", "app.txt"))).toBe(true);
  bots.open("ATLAS AGAIN");
}, 120_000);

it("keeps the fix there while the link is broken, and brings it with the answer once, later", async () => {
  const bot = await bots.bot(here, "Patient"), map = repository("map"), copy = join(home(there), "map");
  await startThere(bot, "Map", map);
  git(copy, "switch", "-qc", "fix");
  const fixed = commit(copy, "app.txt", "fixed\n");
  let tries = 0;
  const mend = bots.wires[1]!.answerInstead(({ route }) => route === "carried-file" && ++tries > 0, { status: 502, error: "The link broke." });
  bots.open("MAP");
  await soon(() => tries > 0).toEqual(true);
  expect(await answersIn(bot, "Map")).toEqual([]);
  mend();
  expect(await finish(bot, "Map")).toContain("on the branch fix");
  expect(git(map, "rev-parse", "fix")).toBe(fixed);
}, 120_000);

it("gives threads started at once the same copy", async () => {
  const left = await bots.bot(here, "Left"), right = await bots.bot(here, "Right"), twin = repository("twin");
  const told = await Promise.all([startThere(left, "Twin one", twin), startThere(right, "Twin two", twin)]);
  expect(told.map((answer) => folderThere(threadIn(answer)))).toEqual([join(home(there), "twin"), join(home(there), "twin")]);
  expect(readdirSync(home(there)).filter((name) => name.startsWith("twin"))).toEqual(["twin"]);
  bots.open("TWIN ONE");
  bots.open("TWIN TWO");
}, 120_000);

it("uses the project that arrived when only the answer was lost, and goes beside a folder that is something else", async () => {
  const bot = await bots.bot(here, "Lost"), pond = repository("pond");
  mkdirSync(join(home(there), "pond"));
  writeFileSync(join(home(there), "pond", "fish.txt"), "carp");
  const mend = bots.wires[1]!.replaceAnswer(({ route }) => route === "project-arrive", { status: 502, error: "The link broke." });
  expect(await startThere(bot, "Pond", pond)).toContain("could not be put on server-a");
  mend();
  const told = await startThere(bot, "Pond again", "pond");
  expect(folderThere(threadIn(told))).toBe(join(home(there), "pond-2"));
  expect(readdirSync(home(there)).filter((name) => name.startsWith("pond")).sort()).toEqual(["pond", "pond-2"]);
  expect(readFileSync(join(home(there), "pond", "fish.txt"), "utf8")).toBe("carp");
  bots.open("POND AGAIN");
}, 120_000);

it("fills an empty clone of a host nothing was pushed to yet", async () => {
  const bot = await bots.bot(here, "Early"), seed = repository("seed"), copy = join(home(there), "seed");
  git(onHost(seed), "update-ref", "-d", "refs/heads/main");
  reachesHost(there);
  await startThere(bot, "Seed", seed);
  expect(readFileSync(join(copy, "app.txt"), "utf8")).toBe("one\n");
  expect(git(copy, "status", "--porcelain")).toBe("");
  writeFileSync(join(home(there), ".gitconfig"), "");
  bots.open("SEED");
}, 120_000);

it("tells the thread where the newest code is when the folder there is on another branch, and never writes over an ignored file", async () => {
  const bot = await bots.bot(here, "Newer"), lake = repository("lake"), copy = join(home(there), "lake");
  await startThere(bot, "Lake", lake);
  await finish(bot, "Lake");
  git(copy, "switch", "-qc", "other");
  commit(lake, "app.txt", "two\n");
  const told = await startThere(bot, "Lake two", "lake");
  expect(told).toContain("is on the branch main there; the folder itself is on other");
  await finish(bot, "Lake two");
  expect(bots.prompt("LAKE TWO-work")).toContain("is on the branch main there");
  git(copy, "switch", "-q", "main");
  writeFileSync(join(copy, ".git", "info", "exclude"), "local.json\n");
  writeFileSync(join(copy, "local.json"), "theirs");
  commit(lake, "local.json", "ours");
  await startThere(bot, "Lake three", "lake");
  expect(readFileSync(join(copy, "local.json"), "utf8")).toBe("theirs");
  bots.open("LAKE THREE");
}, 180_000);

it("says that a thread works without the project when none was named and the project isn't there", async () => {
  const bot = await bots.bot(here, "Plain"), reed = repository("reed");
  bots.script(bot,
    { key: "reed-go", match: ["REED-GO"], steps: [{ tool: "start_thread", arguments: { title: "Reed", message: "REED-WORK", project: reed } }], reply: "Started." },
    { key: "reed-work", match: ["REED-WORK"], steps: [{ tool: "start_thread", arguments: { title: "Reed there", message: "REED-THERE", device: "server-a" } }], reply: "Started there." },
    { key: "reed-there", match: ["REED-THERE"], reply: "Done." },
    { key: "reed-back", match: ["finished"], repeat: true, reply: "Thanks." });
  await bots.say(bot, "REED-GO");
  await soon(() => bots.ran("reed-work")).toEqual(1);
  expect(bots.told("reed-work")[0]).toContain("reed isn't on server-a yet");
  expect(existsSync(join(home(there), "reed"))).toBe(false);
}, 120_000);

it("starts a thread there in a worktree of its own, runs the project's setup command in it, and brings its fix back", async () => {
  const bot = await bots.bot(here, "Nested"), wren = repository("wren"), copy = join(home(there), "wren");
  await startThere(bot, "Wren", wren);
  await finish(bot, "Wren");
  const { id } = (await projectsOn(here)).find((one) => one.name === "wren")!;
  expect((await bots.api(here, "PATCH", `projects/${id}`, { setupCommand: "echo ready > setup.txt" })).status).toBe(200);
  const threadId = threadIn(await startThere(bot, "Wren two", "wren", { isolation: "worktree" })), folder = folderThere(threadId)!;
  expect(folder).not.toBe(copy);
  await bots.reached("WREN TWO-runs");
  expect(readFileSync(join(folder, "setup.txt"), "utf8")).toBe("ready\n");
  const fixed = commit(folder, "app.txt", "fixed\n"), branch = git(folder, "branch", "--show-current");
  expect(await finish(bot, "Wren two")).toContain(`on the branch ${branch} in ${wren}`);
  expect(git(wren, "rev-parse", branch)).toBe(fixed);
}, 120_000);
