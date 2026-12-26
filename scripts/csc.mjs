import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export function compileHelper(name, sources, assemblies = []) {
  const framework = path.join(process.env.WINDIR, "Microsoft.NET", "Framework64", "v4.0.30319");
  const out = path.join(root, "dist-native", name);
  mkdirSync(out, { recursive: true });
  execFileSync(path.join(framework, "csc.exe"), ["/nologo", "/warnaserror", "/optimize+", "/target:winexe", "/platform:x64",
    ...assemblies.map((file) => `/r:${path.join(framework, file)}`), `/out:${path.join(out, `${name}.exe`)}`,
    ...sources.map((source) => path.join(root, "apps", "desktop", source))], { stdio: "inherit" });
}
