import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { crateLicences, partsOf } from "./licences.mjs";

const RUST = "1.101.0";
const SYSTEMS = {
  "win32-x64": { target: "x86_64-pc-windows-msvc", suffix: ".exe", flags: ["-Ctarget-feature=+crt-static", "-Clink-arg=/Brepro"] },
  "darwin-arm64": { target: "aarch64-apple-darwin", suffix: "", flags: ["-Ctarget-cpu=apple-m1"] },
  "linux-x64": { target: "x86_64-unknown-linux-gnu", suffix: "", flags: [] },
};

export function buildRustProgram({ folder, version, about }) {
  const system = `${process.platform}-${process.arch}`;
  if (!SYSTEMS[system]) throw new Error(`no recipe for ${system}; there is one for ${Object.keys(SYSTEMS).join(", ")}`);
  const { target, suffix, flags } = SYSTEMS[system];
  const here = path.join(import.meta.dirname, folder), dist = path.join(import.meta.dirname, "..", "dist-native");
  const crate = `tako-${folder}`, out = path.join(dist, folder), built = path.join(dist, `${folder}-build`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const env = { ...process.env, CARGO_TARGET_DIR: built, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f"), MACOSX_DEPLOYMENT_TARGET: "12.0" };
  if (!flags.length) delete env.CARGO_ENCODED_RUSTFLAGS;
  const run = (program, ...given) => execFileSync(program, given, { cwd: here, env, stdio: "inherit" });
  run("rustup", "toolchain", "install", RUST, "--profile", "minimal", "--target", target);
  run("cargo", `+${RUST}`, "build", "--release", "--locked", "--target", target);
  const program = path.join(built, target, "release", `${crate}${suffix}`);
  copyFileSync(program, path.join(out, `${crate}${suffix}`));

  const cargo = (...given) => execFileSync("cargo", [`+${RUST}`, ...given], { cwd: here, env, encoding: "utf8", maxBuffer: 1 << 28 });
  const name = `${folder}-${version}-${system}`, unzipped = readFileSync(program), zipped = gzipSync(unzipped, { level: 9 });
  writeFileSync(path.join(out, `${name}${suffix}.gz`), zipped);
  writeFileSync(path.join(out, `${name}-LICENSES.txt`), partsOf([about, ...crateLicences({ cargo, crate, target })]));
  const facts = { name: `${name}${suffix}.gz`, bytes: zipped.length, sha256: createHash("sha256").update(zipped).digest("hex"), unzippedBytes: unzipped.length };
  writeFileSync(path.join(out, "built.json"), `${JSON.stringify(facts, null, 2)}\n`);
  console.log(facts);
}
