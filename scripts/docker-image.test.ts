import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { directPortRange } from "../server/screen-direct.ts";

// The published image: the self-hosted server. A pull downloads every layer
// whose digest changed, and a layer's digest changes when anything beneath it does.
const dockerfile = readFileSync(new URL("../deploy/docker/Dockerfile", import.meta.url), "utf8");

interface Step { op: string; args: string }
interface Stage { name: string; from: string; platform?: string; steps: Step[] }

function stages(text: string): Stage[] {
  const all: Stage[] = [];
  let pending = "";
  for (const line of text.split("\n")) {
    if (/^\s*#/.test(line) || (!pending && !line.trim())) continue;
    pending += line.endsWith("\\") ? `${line.slice(0, -1)} ` : line;
    if (line.endsWith("\\")) continue;
    const [, op, args] = /^\s*(\S+)\s*([\s\S]*)$/.exec(pending)!;
    pending = "";
    if (op.toUpperCase() === "FROM") {
      const [, platform, from, name] = /^(?:--platform=(\S+)\s+)?(\S+)(?:\s+AS\s+(\S+))?$/i.exec(args.trim())!;
      all.push({ name: name ?? `#${all.length}`, from, platform, steps: [] });
    } else all.at(-1)?.steps.push({ op: op.toUpperCase(), args: args.trim() });
  }
  return all;
}

const all = stages(dockerfile);
/** Every instruction a target's image is built from, its parents' first. */
function chain(target: string): Step[] {
  const stage = all.find(s => s.name === target);
  if (!stage) throw new Error(`the Dockerfile has no ${target} stage`);
  return [...(all.some(s => s.name === stage.from) ? chain(stage.from) : []), ...stage.steps];
}
const shipped = () => all.filter(s => s.name !== "build").flatMap(s => s.steps);
const npmInstall = (step: Step) => step.op === "RUN" && /\bnpm install\b/.test(step.args);
const browserRun = () => chain("runtime").find(step => step.op === "RUN" && step.args.includes("agent-browser install"))!;

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("container images", () => {
  it("keeps the self-hosted server the default target", () => {
    expect(all.at(-1)!.name).toBe("server");
    expect(all.find(s => s.name === "server")!.from).toBe("runtime");
    // the build arg docker-compose.yml passes keeps its name and empty default
    expect(chain("server")).toContainEqual({ op: "ARG", args: 'ENGINES=""' });
  });

  it("puts the browser and the engines beneath the per-commit app files, so a code change leaves them as they were", () => {
    const steps = chain("server");
    const heavy = steps.flatMap((step, i) => (npmInstall(step) ? [i] : []));
    const app = steps.flatMap((step, i) => (step.op === "COPY" ? [i] : []));
    // agent-browser + Chrome, then the engines, then the app files
    expect(heavy).toHaveLength(2);
    const fromBuild = steps.flatMap((step, i) => (step.op === "COPY" && step.args.includes("--from=build") ? [i] : []));
    expect(fromBuild).toHaveLength(4);
    expect(Math.max(...heavy)).toBeLessThan(Math.min(...app));
    // The Data engine's native tree (DuckDB, resvg) changes on a version bump,
    // not per commit, so it is copied before the per-commit app files.
    const native = steps.findIndex(step => step.op === "COPY" && step.args.includes("/dist-native/duckdb/"));
    expect(native).toBeGreaterThan(-1);
    expect(native).toBeLessThan(Math.min(...fromBuild.filter(i => i !== native)));
  });

  it("leaves no npm or compile cache in a layer: each install removes its own in the same step", () => {
    const installs = shipped().filter(npmInstall);
    expect(installs.length).toBeGreaterThanOrEqual(2);
    for (const { args } of installs) {
      const cache = /--cache (\S+)/.exec(args)?.[1] ?? /\bHOME=(\S+) npm install\b/.exec(args)?.[1];
      expect(cache, args).toMatch(/^\/tmp\//);
      const removed = [...args.matchAll(/\brm -rf ([^;&|]+)/g)].flatMap((match) => match[1]!.trim().split(/\s+/));
      expect(removed, args).toEqual(expect.arrayContaining([cache, "/tmp/node-compile-cache"]));
    }
  });

  it("ships the app files once, without a recursive rewrite", () => {
    for (const { args } of shipped()) expect(args).not.toMatch(/\bch(own|mod) -R\b/);
    // modes are fixed where the files are built, in a stage that is not shipped
    const build = all.find(s => s.name === "build")!.steps.find(step => step.op === "RUN" && step.args.startsWith("pnpm build:server"))!;
    expect(build.args).toMatch(/ && chmod -R go-w dist dist-server skills$/);
    expect(chain("server").filter(step => step.args.includes("--from=build")).every(step => step.args.startsWith("--from=build --chown=maus:maus "))).toBe(true);
  });

  it("keeps the image's runtime contract", () => {
    const last = (steps: Step[], op: string) => steps.filter(step => step.op === op).at(-1)?.args;
    const server = chain("server");
    expect(last(server, "USER")).toBe("maus");
    expect(last(server, "VOLUME")).toBe('["/data"]');
    expect(last(server, "CMD")).toBe('["node", "dist-server/server-launcher.js"]');
    expect(last(server, "HEALTHCHECK")).toContain("http://127.0.0.1:8799/api/health");
    expect(last(chain("runtime"), "ENV")).toMatch(/^AGENT_BROWSER_EXECUTABLE_PATH=\/opt\/duskbot-browser\/chrome .*NODE_ENV=production$/);
  });

  it("pins the direct screen path's UDP range once: the image's ENV, the server's EXPOSE, compose's ports", () => {
    const range = /(?:^|\s)DUSK_SCREEN_DIRECT_PORTS=(\S+)/.exec(chain("runtime").filter(step => step.op === "ENV").map(step => step.args).join(" "))?.[1];
    expect(range).toBeDefined();
    // the server reads it, and it stays below Linux's ephemeral ports (32768 and up), so outgoing sockets never hold one
    const parsed = directPortRange(range)!;
    expect(parsed).toBeDefined();
    expect(parsed.portRangeEnd).toBeLessThan(32768);
    expect(chain("server").filter(step => step.op === "EXPOSE").map(step => step.args)).toContain(`${range}/udp`);
    const compose = parse(readFileSync(new URL("../deploy/docker-compose.yml", import.meta.url), "utf8"));
    expect(compose.services.dusk.ports).toContain(`${range}:${range}/udp`);
  });

  it("never runs a build step with HOME on the volume, so nothing lands in what a fresh volume starts with", () => {
    const steps = chain("server");
    const home = steps.findIndex(step => step.op === "ENV" && /(^|\s)HOME=\/data\b/.test(step.args));
    expect(home).toBeGreaterThan(-1);
    expect(steps.slice(home).filter(step => step.op === "RUN")).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("keeps only agent-browser's native binary, and refuses when the command is not one", () => {
    const { args } = browserRun();
    const start = args.indexOf("native=");
    const end = args.indexOf("&& agent-browser --version", start);
    expect(start).toBeGreaterThan(args.indexOf("agent-browser install"));
    expect(end).toBeGreaterThan(start);
    const prune = args.slice(start, end);
    const run = (target: string, elf = true) => {
      const root = mkdtempSync(join(tmpdir(), "dusk-agent-browser-"));
      temporaryDirectories.push(root);
      const bin = join(root, "lib/node_modules/agent-browser/bin");
      mkdirSync(bin, { recursive: true });
      mkdirSync(join(root, "bin"));
      const names = ["agent-browser-darwin-arm64", "agent-browser-linux-arm64", "agent-browser-linux-musl-x64", "agent-browser-linux-x64", "agent-browser-win32-x64.exe", "agent-browser.js"];
      for (const name of names) writeFileSync(join(bin, name), name === "agent-browser-linux-x64" && elf ? "\x7fELF\x02\x01" : "#!/usr/bin/env node\n", { mode: 0o755 });
      symlinkSync(join(bin, target), join(root, "bin/agent-browser"));
      const result = spawnSync("sh", ["-c", prune], { env: { PATH: `${join(root, "bin")}:/usr/bin:/bin` }, encoding: "utf8" });
      return { status: result.status, left: readdirSync(bin).sort(), names };
    };
    expect(run("agent-browser-linux-x64")).toMatchObject({ status: 0, left: ["agent-browser-linux-x64", "agent-browser.js"] });
    // npm linking the JS wrapper instead must stop the build, not delete every native binary
    const wrapper = run("agent-browser.js");
    expect(wrapper.status).not.toBe(0);
    expect(wrapper.left).toEqual(wrapper.names);
    const script = run("agent-browser-linux-x64", false);
    expect(script.status).not.toBe(0);
    expect(script.left).toEqual(script.names);
  });

  it("builds the server image for linux/arm64 too: the DuckDB tree and the browser follow the image's CPU", () => {
    // The JavaScript build runs once on the build host; only the native tree is per CPU, staged after it.
    const build = all.find(s => s.name === "build")!;
    expect(build.platform).toBe("$BUILDPLATFORM");
    const declared = build.steps.findIndex(step => step.op === "ARG" && step.args === "TARGETARCH");
    expect(declared).toBeGreaterThan(build.steps.findIndex(step => step.op === "RUN" && step.args.startsWith("pnpm build:server")));
    const stage = build.steps.find(step => step.op === "RUN" && step.args.includes("prepare-duckdb.mjs"))!;
    expect(build.steps.indexOf(stage)).toBeGreaterThan(declared);
    if (process.platform !== "win32") {
      for (const [targetArch, arch] of [["amd64", "x64"], ["arm64", "arm64"], ["", "x64"]]) {
        const root = mkdtempSync(join(tmpdir(), "dusk-duckdb-arch-"));
        temporaryDirectories.push(root);
        mkdirSync(join(root, "scripts"));
        // A stand-in for the staging script: it stages the CPU it is told to, and records which.
        writeFileSync(join(root, "scripts/prepare-duckdb.mjs"), 'import { mkdirSync, writeFileSync } from "node:fs"; const d = `dist-native/duckdb/linux-${process.env.DUSK_DUCKDB_ARCH}`; mkdirSync(d, { recursive: true }); writeFileSync(`${d}/arch`, process.env.DUSK_DUCKDB_ARCH);');
        const result = spawnSync("sh", ["-c", stage.args], { cwd: root, env: { PATH: process.env.PATH, TARGETARCH: targetArch }, encoding: "utf8" });
        expect(result.status, `${targetArch}: ${result.stderr}`).toBe(0);
        expect(readdirSync(join(root, "dist-native/duckdb")), targetArch).toEqual(["target"]);
        expect(readFileSync(join(root, "dist-native/duckdb/target/arch"), "utf8"), targetArch).toBe(arch);
      }
    }
    // Chrome for Testing has no Linux ARM64 build: an arm64 image takes Debian's Chromium at the same path.
    const runtime = chain("runtime");
    expect(runtime.slice(0, runtime.indexOf(browserRun()))).toContainEqual({ op: "ARG", args: "TARGETARCH" });
    expect(browserRun().args).toMatch(/if \[ "\$TARGETARCH" = arm64 \]; then .*apt-get install -y --no-install-recommends chromium .*ln -s \/usr\/lib\/chromium\/chromium \/opt\/duskbot-browser\/chrome; +else .*agent-browser install .*; +fi/);
  });

  it("keys the browser layer on the versions it installs, so a release rebuilds it", () => {
    const runtime = all.find(s => s.name === "runtime")!.steps;
    const declared = runtime.findIndex(step => step.op === "ARG" && step.args.startsWith("CHROME_CACHE_TAG="));
    // declared after the apt step, so a Chrome release rebuilds only the browser layer
    expect(declared).toBeGreaterThan(runtime.findIndex(step => step.op === "RUN" && step.args.startsWith("apt-get update")));
    expect(declared).toBeLessThan(runtime.indexOf(browserRun()));
    expect(browserRun().args).toContain("${CHROME_CACHE_TAG");
    expect(runtime.findIndex(step => step.op === "ARG" && step.args.startsWith("CHROMIUM_CACHE_TAG="))).toBeLessThan(runtime.indexOf(browserRun()));
    expect(browserRun().args).toContain("${CHROMIUM_CACHE_TAG");
  });

  it("names the compose server after its domain, so phones and pairing links keep one name across updates", () => {
    const service = parse(readFileSync(new URL("../deploy/docker-compose.yml", import.meta.url), "utf8")).services.dusk;
    // without it the name is the container id, which changes on every pull and up
    expect(service.environment.DUSK_ENVIRONMENT_LABEL).toBe("${DUSK_LABEL:-${DOMAIN}}");
  });

  it("publishes the image compose pulls: the server target, both CPUs, in the namespace the repository's token pushes to", () => {
    const service = parse(readFileSync(new URL("../deploy/docker-compose.yml", import.meta.url), "utf8")).services.dusk;
    expect(service.image).toBe("${DUSK_IMAGE:-ghcr.io/duskbotai/duskbot:latest}");
    // compose builds only when asked to (--build), so `pull` gets the published image
    expect(service.pull_policy).toBeUndefined();
    expect(service.build.dockerfile).toBe("deploy/docker/Dockerfile");
    const workflow = readFileSync(new URL("../.github/workflows/server-image.yml", import.meta.url), "utf8");
    expect(workflow).toContain('image="ghcr.io/$owner/duskbot"');
    expect(workflow).toContain("-f deploy/docker/Dockerfile --target server ");
    expect(workflow).toContain("runner: ubuntu-24.04-arm");
    expect(workflow).toContain('imagetools create -t "$IMAGE:$TAG" "$IMAGE:$TAG-amd64" "$IMAGE:$TAG-arm64"');
    expect(workflow).toContain('node scripts/check-bot-desktop-published.mjs --image "$IMAGE:$TAG"');
    // a plain `docker run` of the image wants the same init and shared memory compose gives it
    expect(workflow).toContain("docker run -d --name server --init --shm-size=512m ");
    for (const doc of ["../docs/self-hosting.md", "../deploy/.env.example"]) {
      const text = readFileSync(new URL(doc, import.meta.url), "utf8");
      expect(text, doc).toContain("ghcr.io/duskbotai/duskbot");
      expect(text, doc).not.toMatch(/ghcr\.io\/(?!duskbotai\/)[\w-]+\/duskbot\b/);
    }
  });

  // An init collects browser processes whose parents exit, and Chrome gets the
  // shared memory dusk bot's desktop containers give it.
  it("runs the compose service of the server image with an init and Chrome's shared memory", () => {
    for (const file of ["../deploy/docker-compose.yml"]) {
      const service = parse(readFileSync(new URL(file, import.meta.url), "utf8")).services.dusk;
      expect(service.init, file).toBe(true);
      expect(service.shm_size, file).toBe("512m");
    }
  });
});
