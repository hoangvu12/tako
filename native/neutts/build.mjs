import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";

const SOURCE = "https://github.com/neuphonic/neutts";
const COMMIT = "dfd1c3c88297c190f69ca6b7f7b3431373a211fa";

const here = import.meta.dirname, dist = path.join(here, "..", "..", "dist-native");
const out = path.join(dist, "neutts"), source = path.join(dist, "neutts-source"), built = path.join(dist, "neutts-build");
for (const folder of [out, source, built]) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
}
const run = (program, given, cwd = source) => execFileSync(program, given, { cwd, stdio: "inherit" });
run("git", ["init", "--quiet"]);
run("git", ["fetch", "--quiet", "--depth", "1", SOURCE, COMMIT]);
run("git", ["-c", "core.autocrlf=false", "checkout", "--quiet", "FETCH_HEAD"]);

const isWindows = process.platform === "win32", program = `tako-neutts${isWindows ? ".exe" : ""}`;
run("cmake", ["-S", here, "-B", built, `-DNEUTTS_SOURCE=${source.replaceAll("\\", "/")}`, "-DCMAKE_BUILD_TYPE=Release", ...(isWindows ? ["-T", "ClangCL"] : [])]);
run("cmake", ["--build", built, "--config", "Release", "--parallel", String(availableParallelism()), "--target", "tako-neutts"]);
copyFileSync([path.join(built, program), path.join(built, "Release", program)].find(existsSync), path.join(out, program));
cpSync(path.join(built, "neutts-data"), path.join(out, "neutts-data"), { recursive: true });
for (const part of ["LICENSE", "THIRD_PARTY_NOTICES.md", "licenses"]) cpSync(path.join(source, "runtime", part), path.join(out, part), { recursive: true });

const inside = readdirSync(out, { recursive: true }).map((file) => file.replaceAll("\\", "/")).filter((file) => statSync(path.join(out, file)).isFile()).toSorted();
const name = `neutts-${COMMIT.slice(0, 8)}-${process.platform}-${process.arch}.tgz`;
run("tar", ["-czf", name, ...inside], out);
const packed = readFileSync(path.join(out, name));
const facts = { name, bytes: packed.length, sha256: createHash("sha256").update(packed).digest("hex"), inside: inside.map((file) => ({ from: file, bytes: statSync(path.join(out, file)).size })) };
writeFileSync(path.join(out, "built.json"), `${JSON.stringify(facts, null, 2)}\n`);
console.log(facts);
