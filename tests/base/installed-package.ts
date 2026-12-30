import { LeftOut } from "./left-out.ts";
import type { Installed } from "./tako.ts";

export function theInstalledPackage(): Installed {
  const program = process.env.TAKO_TEST_INSTALLED_TAKO;
  if (!program) throw new LeftOut("it needs the server package installed by npm, and TAKO_TEST_INSTALLED_TAKO names none; after each merge that changes the app, .github/workflows/main.yml installs one and runs this test on it");
  return { command: [program, "serve"], installsInto: () => ({}) };
}
