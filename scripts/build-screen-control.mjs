import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist-native", "screen-control");
const compiler = path.join(process.env.WINDIR, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");

mkdirSync(out, { recursive: true });
execFileSync(compiler, ["/nologo", "/warnaserror", "/optimize+", "/target:winexe", "/platform:x64", `/out:${path.join(out, "screen-control.exe")}`,
  path.join(root, "apps", "desktop", "screens", "screen-control.cs")], { stdio: "inherit" });
