import { execFile } from "node:child_process";

const LONGEST_MS = 5_000;

const reg = (...args: string[]) => new Promise<string | null>((resolve) => {
  execFile("reg", args, { encoding: "utf8", timeout: LONGEST_MS, windowsHide: true }, (error, stdout) => resolve(error ? null : stdout));
});

/** `reg query` prints a key on a line of its own and, below it, `    name    REG_TYPE    data`. */
export function parseRegistry(output: string, key: string): Map<string, string> {
  const values = new Map<string, string>();
  const root = key.replace(/^HKLM/u, "HKEY_LOCAL_MACHINE").replace(/^HKCU/u, "HKEY_CURRENT_USER").toLowerCase();
  let below = "";
  for (const line of output.split(/\r?\n/u)) {
    const value = /^ {4}(.+?) {4}REG_\w+ {4}(.*)$/u.exec(line);
    if (value) values.set(`${below}${value[1]}`, value[2]!);
    else if (line.toLowerCase().startsWith(root)) below = line.slice(root.length + 1).replace(/(?<=.)$/u, "\\");
  }
  return values;
}

/** A key's values and those of the keys below it, by `name` and `key\name`. */
export async function registryValues(key: string): Promise<Map<string, string>> {
  return parseRegistry(await reg("query", key, "/s") ?? "", key);
}

/** The value a key has without a name; `reg` prints that name in the person's language. */
export async function registryDefault(key: string): Promise<string | null> {
  return [...parseRegistry(await reg("query", key, "/ve") ?? "", key).values()][0] ?? null;
}

export async function setRegistryDefault(key: string, value: string): Promise<void> {
  if (await reg("add", key, "/ve", "/t", "REG_SZ", "/d", value, "/f") === null) throw new Error(`could not write ${key}`);
}

export async function deleteRegistryKey(key: string): Promise<void> {
  await reg("delete", key, "/f");
}
