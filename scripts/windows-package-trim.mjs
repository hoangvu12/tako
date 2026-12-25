import { readdir } from "node:fs/promises";
import path from "node:path";

const COMPILER_OUTPUT = ["apps", "scripts", "server", "shared", "src"];

export async function checkWindowsServer(resources, required) {
  let server = [];
  try {
    server = await readdir(path.join(resources, "server"));
  } catch (error) {
    if (error?.code !== "ENOENT" || required) throw error;
  }
  const compiled = COMPILER_OUTPUT.filter((name) => server.includes(name));
  if (compiled.length) throw new Error(`The packaged server carries tsc output beside its bundles: ${compiled.join(", ")}`);
}
