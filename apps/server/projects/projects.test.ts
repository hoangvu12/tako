import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { removeTempDir } from "../testing/cleanup.ts";
import { createProjects, type Added } from "./projects.ts";
import { repoAddress } from "./repo-address.ts";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "tako-projects-")));
let world = "", round = 0;
beforeEach(() => { world = join(base, String(++round)); });
afterAll(() => removeTempDir(base));

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=Sample", "-c", "user.email=sample@example.com", ...args], { stdio: "pipe" }).toString();

function folder(...parts: string[]): string {
  const path = join(world, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
}
function repository(name: string, remote?: string): string {
  const path = folder(name);
  git(path, "init", "-q", "-b", "main");
  writeFileSync(join(path, "readme.md"), name);
  git(path, "add", ".");
  git(path, "commit", "-qm", "start");
  if (remote) git(path, "remote", "add", "origin", remote);
  return path;
}
const on = (device: string) => createProjects({
  dataDir: folder("data", device), changed: () => {},
  link: { id: device, call: () => Promise.reject(new Error("no other computer here")), handle: () => {} },
});
function added(result: Added) {
  if ("error" in result) throw new Error(result.error);
  return result;
}

describe("a repository's address", () => {
  it("is the same however it is written", () => {
    for (const url of ["https://github.com/Acme/Garden.git", "git@github.com:acme/garden.git", "ssh://git@github.com:22/acme/garden", "https://someone:secret@github.com/acme/garden/", "github.com/acme/garden", "https://github.com/acme/garden?tab=readme", "github.com/acme/garden?tab=readme"]) {
      expect(repoAddress(url), url).toBe("github.com/acme/garden");
    }
  });

  it("is not a folder's path or a plain name", () => {
    for (const text of ["/home/someone/garden", "C:\\code\\garden", "C:/code/garden", "../garden", "garden", "file:///srv/garden.git", ""]) expect(repoAddress(text), text).toBeUndefined();
  });
});

describe("adding a project", () => {
  it("names it after its folder, and adding it again changes nothing", async () => {
    const projects = on("one"), garden = repository("garden");
    expect(added(await projects.add({ path: garden }))).toMatchObject({ isNew: true, path: garden, project: { name: "garden" } });
    expect(added(await projects.add({ path: garden })).isNew).toBe(false);
    expect(projects.shown()).toMatchObject([{ name: "garden", copies: [{ deviceId: "one", path: garden }] }]);
  });

  it("counts a subfolder and a worktree as the project they came from", async () => {
    const projects = on("one"), garden = repository("garden");
    git(garden, "worktree", "add", "-q", "-b", "roses", join(world, "garden-roses"));
    const { project } = added(await projects.add({ path: folder("garden", "beds") }));
    expect(project.name).toBe("garden");
    expect((await projects.ofFolder(join(world, "garden-roses")))?.project?.id).toBe(project.id);
    expect(added(await projects.add({ path: join(world, "garden-roses") }))).toMatchObject({ isNew: false, path: garden });
  });

  it("takes a folder without a repository, and everything inside it counts as that project", async () => {
    const projects = on("one"), notes = folder("notes");
    const { project } = added(await projects.add({ path: notes }));
    expect((await projects.ofFolder(folder("notes", "2026")))?.project?.id).toBe(project.id);
    expect((await projects.ofFolder(folder("notes-old")))?.project).toBeUndefined();
  });

  it("takes another folder for a project when the person says so, but not one of another project", async () => {
    const projects = on("one"), garden = repository("garden"), copy = folder("copy");
    const { project } = added(await projects.add({ path: garden }));
    expect(await projects.setFolder(project.id, { deviceId: "one", path: copy })).toMatchObject({ path: copy });
    expect(projects.shown()).toMatchObject([{ id: project.id, name: "garden", copies: [{ path: copy }] }]);
    const notes = folder("notes");
    await projects.add({ path: notes });
    expect(await projects.setFolder(project.id, { deviceId: "one", path: notes })).toMatchObject({ error: expect.stringContaining("notes") });
  });

  it("keeps a project's repository while another computer has it, and gives a repository added later a project of its own", async () => {
    const one = on("one"), two = on("two"), address = "https://git.example.com/acme/garden.git", other = "https://git.example.com/acme/harbor.git";
    const { project } = added(await one.add({ path: repository("garden", address) }));
    const harbor = repository("harbor", other);
    added(await two.add({ path: repository("two/garden", address) }));
    const alone = one.doc.read();
    one.doc.write(one.doc.merge(alone, two.doc.read(), {}));
    expect(await one.setFolder(project.id, { deviceId: "one", path: harbor })).toMatchObject({ error: expect.stringContaining("another repository") });
    one.doc.write(alone);
    expect(await one.setFolder(project.id, { deviceId: "one", path: harbor })).toMatchObject({ path: harbor });
    added(await one.add({ path: repository("garden-again", address) }));
    expect(one.shown()).toMatchObject([{ id: project.id, address: "git.example.com/acme/harbor" }, { address: "git.example.com/acme/garden" }]);
  });

  it("answers with the folder a project already has when a second copy is added", async () => {
    const projects = on("one"), address = "https://git.example.com/acme/garden.git", garden = repository("garden", address);
    await projects.add({ path: garden });
    expect(added(await projects.add({ path: repository("garden-2", address) })).path).toBe(garden);
  });

  it("takes the copy the person picked for a project it knows, but not a part or a worktree of the copy it has", async () => {
    const projects = on("one"), address = "https://git.example.com/acme/garden.git", garden = repository("garden", address), second = repository("garden-2", address), notes = folder("notes");
    const { project } = added(await projects.add({ path: garden }));
    git(garden, "worktree", "add", "-q", "-b", "roses", join(world, "garden-roses"));
    for (const path of [folder("garden", "beds"), join(world, "garden-roses")]) expect(added(await projects.add({ path, instead: true }))).toMatchObject({ isNew: false, path: garden });
    expect(added(await projects.add({ path: second, instead: true }))).toMatchObject({ isNew: false, path: second, project: { id: project.id } });
    expect(projects.shown()).toMatchObject([{ id: project.id, copies: [{ deviceId: "one", path: second }] }]);
    await projects.add({ path: notes });
    expect(added(await projects.add({ path: folder("notes", "2026"), instead: true }))).toMatchObject({ isNew: false, path: notes });
  });

  it("knows a folder without an address again after it moved", async () => {
    const projects = on("one"), { project } = added(await projects.add({ path: folder("notes") }));
    folder("papers");
    renameSync(join(world, "notes"), join(world, "papers", "notes"));
    expect(added(await projects.add({ path: join(world, "papers", "notes") }))).toMatchObject({ isNew: false, project: { id: project.id } });
    expect(projects.here(project.id)).toBe(join(world, "papers", "notes"));
  });

  it("keeps two copies without an address as two projects", async () => {
    const projects = on("one");
    added(await projects.add({ path: repository("a/garden") }));
    added(await projects.add({ path: repository("b/garden") }));
    expect(projects.list()).toHaveLength(2);
    expect(projects.named("garden")).toMatchObject({ error: expect.stringContaining("2 projects are called") });
  });

  it("never takes one of Tako's own folders", async () => {
    const projects = on("one"), own = folder("data", "one", "workspaces", "bot");
    expect(await projects.add({ path: own })).toMatchObject({ error: expect.stringContaining("Tako's own") });
    expect(await projects.ofFolder(own)).toBeUndefined();
  });

  it("clones a repository's address, finds the copy the next time and says when there is no such repository", async () => {
    const projects = on("one"), bare = join(world, "host", "acme", "garden.git");
    git(folder("host"), "clone", "-q", "--bare", repository("source"), bare);
    git(base, "config", "--global", `url.${join(world, "host")}/.insteadOf`, "https://git.example.com/");
    const into = folder("code");
    const first = added(await projects.add({ address: "https://git.example.com/acme/garden", into }));
    expect(first).toMatchObject({ isNew: true, path: join(into, "garden"), project: { name: "garden", address: "git.example.com/acme/garden" } });
    expect(existsSync(join(into, "garden", "readme.md"))).toBe(true);
    expect(added(await projects.add({ address: "git@git.example.com:acme/garden.git" }))).toMatchObject({ isNew: false, path: join(into, "garden") });
    const elsewhere = on("two"), address = "https://git.example.com/acme/garden?tab=readme", place = folder("both");
    const both = (await Promise.all([1, 2].map(() => elsewhere.add({ address, into: place })))).map(added);
    expect(both.map(({ isNew }) => isNew)).toEqual([true, false]);
    expect(await projects.add({ address: "https://git.example.com/acme/nothing", into: "code" })).toMatchObject({ error: expect.stringContaining("full path") });
    expect(await projects.add({ address: "https://git.example.com/acme/nothing", into })).toMatchObject({ error: expect.stringContaining("git.example.com/acme/nothing") });
    expect(readdirSync(into)).toEqual(["garden"]);
  });
});

describe("naming a project to work in", () => {
  it("takes its name, its address or a folder's path, and works in exactly the folder that was named", async () => {
    const projects = on("one"), garden = repository("garden", "https://git.example.com/acme/garden.git"), beds = folder("garden", "beds");
    expect(await projects.workIn(beds)).toMatchObject({ cwd: beds, isNew: true, project: { name: "garden" } });
    for (const text of ["Garden", "git@git.example.com:acme/garden.git", garden]) expect(await projects.workIn(text), text).toMatchObject({ cwd: garden, isNew: false });
    renameSync(garden, join(world, "moved"));
    expect(await projects.workIn("Garden")).toMatchObject({ error: expect.stringContaining(garden) });
    expect(await projects.workIn("orchard")).toMatchObject({ error: expect.stringMatching(/No project is called "orchard".*garden/u) });
  });
});

describe("the same projects on every computer", () => {
  it("shows one project for one address, each computer with its own copy, and keeps a new name and a removal", async () => {
    const one = on("one"), two = on("two"), address = "https://git.example.com/acme/garden.git";
    const first = added(await one.add({ path: repository("one/garden", address) })).project;
    added(await two.add({ path: repository("two/plot", address) }));
    const together = one.doc.merge(one.doc.read(), two.doc.read(), {});
    one.doc.write(together);
    two.doc.write(together);
    for (const projects of [one, two]) expect(projects.shown()).toMatchObject([{ copies: [{ deviceId: "one" }, { deviceId: "two" }] }]);

    const seen = two.doc.seen(two.doc.read());
    one.change(first.id, { name: "Kitchen garden" });
    two.doc.write(two.doc.merge(one.doc.read(), two.doc.read(), seen));
    expect(two.shown()).toMatchObject([{ name: "Kitchen garden" }]);

    const seenAfter = two.doc.seen(two.doc.read());
    one.remove(first.id);
    two.doc.write(two.doc.merge(one.doc.read(), two.doc.read(), seenAfter));
    expect(two.shown()).toEqual([]);
  });
});
