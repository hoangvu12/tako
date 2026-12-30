import { readFileSync } from "node:fs";
import path from "node:path";
import { buildRustProgram } from "../rust-program.mjs";

const [, source, commit] = /git = "([^"]+)", rev = "([^"]+)"/.exec(readFileSync(path.join(import.meta.dirname, "Cargo.toml"), "utf8"));
buildRustProgram({ folder: "pokka", version: commit.slice(0, 8), about: `Tako's program around pokka-core, built from ${source} at ${commit}.` });
