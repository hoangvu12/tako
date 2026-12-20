import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";

const [base, ...tests] = process.argv.slice(2);
if (!base) throw new Error("Usage: node scripts/check-changed.mjs BASE [test files...]");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter(Boolean);
const files = base === "--manifest"
  ? JSON.parse(readFileSync(tests.shift(), "utf8"))
  : [...git("diff", "--no-renames", "--name-only", "-z", base, "--"), ...git("ls-files", "-oz", "--exclude-standard")];
if (!files.length) throw new Error("No changes; check the base ref");

const projects = ["tsconfig.json", ...["sources", "tests-top", "tests-nested"].map(name => `apps/server/tsconfig.${name}.json`)];
function project(file) {
  if (!existsSync(file) || !/\.tsx?$/.test(file) || /(?:\.d\.ts|\/testing\/|\/pi-mcp-extension\.ts$)/.test(file)) return -1;
  if (file.startsWith("apps/web/src/")) return 0;
  if (!/^apps\/(server|companion)\/.*\.ts$/.test(file)) return -1;
  if (!file.endsWith(".test.ts")) return 1;
  return /^apps\/server\/[^/]+$/.test(file) ? 2 : 3;
}
const selected = new Set(files.map(project));
const full = selected.has(-1);
const configs = projects.filter((_, i) => full || selected.has(i));
const workers = Math.min(4, availableParallelism());
const env = { ...process.env, DUSK_VITEST_WORKERS: String(workers), DUSK_VITEST_E2E: "all" };
function run(bin, args) {
  const start = Date.now();
  console.log(bin, ...args);
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { env, stdio: "inherit" });
    proc.on("error", reject);
    proc.on("exit", code => {
      console.log(`${bin}: ${(Date.now() - start) / 1000}s, exit ${code}`);
      if (code !== 0) process.exitCode = 1;
      resolve();
    });
  });
}
async function types() {
  const commands = configs.map(config => `tsgo --noEmit --incremental --tsBuildInfoFile node_modules/.${config.replaceAll("/", "-")}.tsbuildinfo -p ${config}`);
  const pin = JSON.parse(readFileSync("package.json", "utf8")).scripts["typecheck:fast"].match(/--package=\S+/)?.[0];
  const script = ["failed=0", ...commands.map(command => `${command} || failed=1`), "exit $failed"].join("; ");
  if (existsSync("node_modules/.bin/tsgo")) await run("pnpm", ["exec", "sh", "-c", script]);
  else if (pin) await run("pnpm", [pin, "dlx", "-c", script]);
  else throw new Error("Install tsgo before checking");
}
async function suites() {
  const vp = args => run("node_modules/.bin/vp", ["test", ...args]);
  if (full) return vp(["run"]);
  const direct = files.filter(file => file.endsWith(".test.ts"));
  const sources = files.filter(file => !direct.includes(file));
  if (sources.length && !tests.length) {
    for (const source of sources) await vp(["related", "--run", source]);
  }
  const named = [...new Set([...direct, ...tests])];
  if (named.length) await vp(["run", ...named]);
}
await Promise.all([types(), suites()]);
