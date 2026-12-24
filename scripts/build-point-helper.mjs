import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist-native", "point-helper");
const framework = path.join(process.env.WINDIR, "Microsoft.NET", "Framework64", "v4.0.30319");
const assemblies = ["WPF\\UIAutomationClient.dll", "WPF\\UIAutomationTypes.dll", "WPF\\WindowsBase.dll", "Accessibility.dll", "System.Web.Extensions.dll", "System.Drawing.dll"];

mkdirSync(out, { recursive: true });
execFileSync(path.join(framework, "csc.exe"), ["/nologo", "/warnaserror", "/optimize+", "/target:winexe", "/platform:x64",
  ...assemblies.map((file) => `/r:${path.join(framework, file)}`), `/out:${path.join(out, "point-helper.exe")}`,
  path.join(root, "apps", "desktop", "point", "helper", "*.cs")], { stdio: "inherit" });
