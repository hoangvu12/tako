import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

interface ListedProcess {
  args: string;
  /** Exact arguments where the system keeps them apart (Linux). */
  argv?: string[];
}

function execText(file: string, args: readonly string[]): Promise<string | null> {
  return new Promise((done) => {
    execFile(file, [...args], { encoding: "utf8", timeout: 10_000, windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, LC_ALL: "C" } }, (error, stdout) => done(error ? null : stdout));
  });
}

function linuxProcesses(): ListedProcess[] | null {
  let names: string[];
  try { names = readdirSync("/proc"); } catch { return null; }
  const found: ListedProcess[] = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const argv = readFileSync(`/proc/${name}/cmdline`, "utf8").split("\0").filter(Boolean);
      found.push({ args: argv.join(" "), argv });
    } catch {}
  }
  return found;
}

/** Every process with its arguments, or null where the system will not list them. */
export async function listProcesses(): Promise<ListedProcess[] | null> {
  if (process.platform === "linux") return linuxProcesses();
  if (process.platform === "win32") {
    const json = await execText("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      "Get-CimInstance Win32_Process -Filter \"Name LIKE '%chrome%'\" | Select-Object CommandLine | ConvertTo-Json -Compress",
    ]);
    if (json === null) return null;
    if (!json.trim()) return [];
    try {
      const parsed = JSON.parse(json) as unknown;
      const rows = (Array.isArray(parsed) ? parsed : [parsed]) as Array<{ CommandLine?: string | null }>;
      return rows.map((row) => ({ args: row.CommandLine ?? "" }));
    } catch {
      return null;
    }
  }
  const listing = await execText("ps", ["-A", "-ww", "-o", "args="]);
  return listing === null ? null : listing.split("\n").map((args) => ({ args }));
}

/** The --user-data-dir of a process; paths may hold spaces where the system joins arguments with them. */
export function userDataDirOf(listed: ListedProcess): string | null {
  const exact = listed.argv?.find((arg) => arg.startsWith("--user-data-dir="));
  if (exact) return exact.slice("--user-data-dir=".length);
  const quoted = /(?:"--user-data-dir=([^"]+)"|--user-data-dir="([^"]+)")/.exec(listed.args);
  if (quoted) return quoted[1] ?? quoted[2] ?? null;
  const bare = /--user-data-dir=(.+?)(?=\s+--|\s+(?:about:blank|https?:\/\/|data:)|$)/.exec(listed.args);
  return bare?.[1]?.trim() ?? null;
}
