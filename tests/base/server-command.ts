import { join } from "node:path";
import { fileURLToPath } from "node:url";

const THIS_REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));

export const SERVER_VERSION_FILE = "package.json";
export const buildCommandIn = (repository: string): string => join(repository, "scripts/bundle-server.mjs");
export const movedClockIn = (repository: string): string => join(repository, "apps/server/testing/moved-clock-hooks.mjs");

export const serverCommandIn = (repository: string): string[] => [
  process.execPath, "--experimental-strip-types",
  "--import", join(THIS_REPOSITORY, "tests/base/keeps-compiled-code.mjs"),
  "--import", movedClockIn(repository),
  join(repository, "apps/server/index.ts"),
];

export const serverCommand = (): string[] => {
  const replaced = process.env.TAKO_TEST_SERVER_COMMAND;
  return replaced ? JSON.parse(replaced) as string[] : serverCommandIn(THIS_REPOSITORY);
};

export const serverRepository = (): string => join(serverCommand().at(-1)!, "../../..");

export const takoCommand = (): string[] => [process.execPath, "--experimental-strip-types", join(serverRepository(), "apps/server/tako.ts")];

export const browserInstallCommand = (): string[] => [process.execPath, "--experimental-strip-types", join(THIS_REPOSITORY, "apps/server/tako.ts"), "browser", "install"];

export const browserExtension = (): string => join(serverRepository(), "apps/server/browser/open-browser/extension");
