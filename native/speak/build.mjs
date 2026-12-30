import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { crateLicences, partsOf } from "../licences.mjs";

const SOURCE = "https://github.com/gradium-ai/xn-ptts";
const COMMIT = "9f321ec5cd13610376f8ec760cdaffc1010b13e4";
const RUST = "1.101.0";
const SYSTEMS = {
  "win32-x64": { target: "x86_64-pc-windows-msvc", suffix: ".exe", flags: ["-Ctarget-cpu=x86-64-v3", "-Ctarget-feature=+crt-static", "-Clink-arg=/Brepro"] },
  "darwin-arm64": { target: "aarch64-apple-darwin", suffix: "", flags: ["-Ctarget-cpu=apple-m1"] },
};

const system = `${process.platform}-${process.arch}`;
if (!SYSTEMS[system]) throw new Error(`no recipe for ${system}; there is one for ${Object.keys(SYSTEMS).join(" and ")}`);
const { target, suffix, flags } = SYSTEMS[system];

const root = path.join(import.meta.dirname, "..", "..");
const source = path.join(root, "dist-native", "speak-source"), out = path.join(root, "dist-native", "speak");
for (const folder of [source, out]) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
}

const env = {
  ...process.env,
  CARGO_ENCODED_RUSTFLAGS: [...flags, "-Cstrip=symbols", `--remap-path-prefix=${source}=phonon`].join("\x1f"),
  LIBOPUS_BUNDLED: "1", LIBOPUS_STATIC: "1", CMAKE_TOOLCHAIN_FILE: path.join(import.meta.dirname, "static-runtime.cmake"), MACOSX_DEPLOYMENT_TARGET: "12.0",
};
const run = (program, ...given) => execFileSync(program, given, { cwd: source, env, stdio: "inherit" });
const answerOf = (program, ...given) => execFileSync(program, given, { cwd: source, env, encoding: "utf8", maxBuffer: 1 << 28 });

run("git", "init", "--quiet");
run("git", "fetch", "--quiet", "--depth", "1", SOURCE, COMMIT);
run("git", "-c", "core.autocrlf=false", "checkout", "--quiet", "FETCH_HEAD");
run("git", "apply", path.join(import.meta.dirname, "ends-with-stdin.patch"));
run("rustup", "toolchain", "install", RUST, "--profile", "minimal", "--target", target);
run("cargo", `+${RUST}`, "build", "--release", "--locked", "-p", "ptts-ws-server", "--target", target);

const licences = () => partsOf([
  `Phonon's streaming server, built from ${SOURCE} at ${COMMIT} with one change: --ends-with-stdin.`,
  ...["LICENSE-MIT", "LICENSE-APACHE"].map((name) => readFileSync(path.join(source, name), "utf8").trim()),
  ...crateLicences({ cargo: (...given) => answerOf("cargo", `+${RUST}`, ...given), crate: "ptts-ws-server", target }),
]);

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const program = readFileSync(path.join(source, "target", target, "release", `ptts-ws-server${suffix}`));
const zipped = gzipSync(program, { level: 9 });
const name = `phonon-${COMMIT.slice(0, 8)}-${system}${suffix}.gz`;
const built = { name, bytes: zipped.length, sha256: sha256(zipped), unzippedBytes: program.length };
writeFileSync(path.join(out, name), zipped);
writeFileSync(path.join(out, `phonon-${COMMIT.slice(0, 8)}-${system}-LICENSES.txt`), licences());
writeFileSync(path.join(out, "built.json"), `${JSON.stringify(built, null, 2)}\n`);
console.log(built);
