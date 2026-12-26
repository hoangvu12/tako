import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { askPackage } from "../apps/server/app-actions/package-process.ts";
import { createPackageStore } from "../apps/server/app-actions/packages.ts";

const CATALOG = join(dirname(fileURLToPath(import.meta.url)), "../apps/server/app-actions/catalog");
const AT_ONCE = 16;

export const brief = (text, most) => { const line = (text ?? "").replace(/\s+/gu, " ").trim(); return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line; };

export async function each(list, atOnce, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { for (let item = queue.shift(); item; item = queue.shift()) await work(item); }));
}

export async function writeEvents(work) {
  const apps = JSON.parse(readFileSync(join(CATALOG, "apps.json"), "utf8"));
  const root = join(work, "packages");
  mkdirSync(root, { recursive: true });
  const store = createPackageStore(root);
  const events = {}, silent = [];
  await each(apps, AT_ONCE, async (app) => {
    const described = await askPackage(app.main, await store.folder(app), { do: "describe" });
    if (described.do !== "describe") { silent.push(app.id); return; }
    const found = described.events.map(({ name, label, about, way }) => ({ name, label, about: brief(about, 160), way }));
    if (found.length) events[app.id] = found;
  });
  if (silent.length) throw new Error(`These apps didn't load: ${silent.sort().join(", ")}`);
  const ids = apps.map((app) => app.id).filter((id) => events[id]);
  writeFileSync(join(CATALOG, "events.json"), `{\n${ids.map((id) => `${JSON.stringify(id)}:${JSON.stringify(events[id])}`).join(",\n")}\n}\n`);
  const having = (way) => ids.filter((id) => events[id].some((event) => event.way === way)).length;
  return { apps: apps.length, withEvents: ids.length, events: ids.reduce((sum, id) => sum + events[id].length, 0), appsBy: Object.fromEntries(["check", "push", "by-hand", "owner"].map((way) => [way, having(way)])) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const work = process.env.APP_CATALOG_WORK;
  if (!work) throw new Error("This downloads and loads the package of every app in the list: run it in a sandbox, with APP_CATALOG_WORK set to a folder there for the downloads.");
  console.log(JSON.stringify(await writeEvents(work), null, 1));
}
