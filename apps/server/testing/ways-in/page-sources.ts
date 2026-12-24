import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = new URL("../../../../", import.meta.url).pathname;

export type Sources = Readonly<Record<string, string>>;

/** The page's and the phone app's own code and the names a backup carries, by path in the repo, without tests. */
export function pageSources(): Sources {
  const files = ["apps/web/src", "apps/mobile/src"].flatMap((dir) =>
    readdirSync(join(REPO, dir), { recursive: true, encoding: "utf8" }).map((file) => `${dir}/${file}`));
  return Object.fromEntries([...files, "packages/shared/workspace-backup-client.ts"]
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|d)\.tsx?$/.test(file))
    .map((file) => [file, readFileSync(join(REPO, file), "utf8")]));
}
