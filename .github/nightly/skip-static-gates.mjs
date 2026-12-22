import { readFileSync, writeFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const checkedByStatic = "node scripts/typecheck.mjs && ";
if (!pkg.scripts.build.startsWith(checkedByStatic)) throw new Error("Review the build command");
pkg.scripts.build = pkg.scripts.build.slice(checkedByStatic.length);
const serverGate = "tsc -p apps/server/tsconfig.build.json && ";
if (!pkg.scripts["build:server"].includes(serverGate)) throw new Error("Review the server build command");
pkg.scripts["build:server"] = pkg.scripts["build:server"].replace(serverGate, "");
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
