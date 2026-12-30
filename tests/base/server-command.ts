import { fileURLToPath } from "node:url";

const inRepository = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

const TODAYS_SERVER_WITH_THE_TEST_CLOCK = [
  process.execPath, "--experimental-strip-types",
  "--import", inRepository("apps/server/testing/moved-clock-hooks.mjs"),
  inRepository("apps/server/index.ts"),
];

export const serverCommand = (): string[] => {
  const replaced = process.env.TAKO_TEST_SERVER_COMMAND;
  return replaced ? JSON.parse(replaced) as string[] : TODAYS_SERVER_WITH_THE_TEST_CLOCK;
};
