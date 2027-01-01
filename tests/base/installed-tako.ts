import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll } from "vite-plus/test";
import type { PretendReleasePage } from "./release-page.ts";
import { buildCommandIn, movedClockIn, serverRepository, SERVER_VERSION_FILE } from "./server-command.ts";

export const npmGoesInto = (programs: string): void => symlinkSync(join(dirname(process.execPath), "npm"), join(programs, "npm"));

const LONGEST_BUILD_MS = 60_000, FIRST_LOOK_MS = 60_000;

export class InstalledTako {
  readonly releases: PretendReleasePage;
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-installed-"));
  readonly #package = join(this.#folder, "prefix/lib/node_modules/tako");

  constructor(releases: PretendReleasePage) {
    this.releases = releases;
  }

  async isBuilt(): Promise<void> {
    const repository = serverRepository(), build = join(this.#folder, "build"), server = join(this.#package, "dist-server");
    mkdirSync(build);
    cpSync(join(repository, "scripts"), join(build, "scripts"), { recursive: true });
    for (const name of ["apps", "packages", "node_modules", "third_party", SERVER_VERSION_FILE]) symlinkSync(join(repository, name), join(build, name));
    await promisify(execFile)(process.execPath, [buildCommandIn(build)]);
    mkdirSync(this.#package, { recursive: true });
    renameSync(join(build, "dist-server"), server);
    cpSync(join(server, SERVER_VERSION_FILE), join(this.#package, SERVER_VERSION_FILE));
    writeFileSync(join(this.#package, "cli.js"), `import "./dist-server/tako.js";\n`);
    renameSync(join(server, "index.js"), join(server, "server.js"));
    writeFileSync(join(server, "index.js"), `import ${JSON.stringify(movedClockIn(repository))};\nimport "./server.js";\n`);
  }

  async installsInto(programs: string): Promise<Record<string, string>> {
    npmGoesInto(programs);
    return {
      ...await this.releases.opens(), TAKO_AUTO_UPDATE_FIRST_LOOK_MS: String(FIRST_LOOK_MS),
      NPM_CONFIG_REGISTRY: "http://127.0.0.1:9", NPM_CONFIG_UPDATE_NOTIFIER: "false",
    };
  }

  get command(): string[] {
    return [process.execPath, join(this.#package, "cli.js"), "serve", "--no-pair"];
  }

  goes(): void {
    rmSync(this.#folder, { recursive: true, force: true });
  }
}

export function installedTakoForThisFile(releases: PretendReleasePage): InstalledTako {
  const installed = new InstalledTako(releases);
  beforeAll(() => installed.isBuilt(), LONGEST_BUILD_MS);
  afterAll(() => installed.goes());
  return installed;
}
