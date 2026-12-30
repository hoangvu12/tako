import { join } from "node:path";
import { fileURLToPath } from "node:url";

const THIS_REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));

export const serverCommandIn = (repository: string): string[] => [
  process.execPath, "--experimental-strip-types",
  "--import", join(THIS_REPOSITORY, "tests/base/keeps-compiled-code.mjs"),
  "--import", join(repository, "apps/server/testing/moved-clock-hooks.mjs"),
  join(repository, "apps/server/index.ts"),
];

export const serverCommand = (): string[] => {
  const replaced = process.env.TAKO_TEST_SERVER_COMMAND;
  return replaced ? JSON.parse(replaced) as string[] : serverCommandIn(THIS_REPOSITORY);
};

export const browserInstallCommand = (): string[] => [process.execPath, "--experimental-strip-types", join(THIS_REPOSITORY, "apps/server/tako.ts"), "browser", "install"];
