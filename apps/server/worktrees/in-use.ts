import { execFile } from "node:child_process";
import { readdir, readFile, readlink, realpath } from "node:fs/promises";
import { posix } from "node:path";

export async function inUse(folder: string, name: string): Promise<boolean> {
  const real = await realpath(folder);
  if (process.platform === "linux") return usedOnLinux(real, name);
  if (process.platform === "darwin") return usedOnMac(real, name);
  return namedOnWindows(name);
}

interface Mount { device: string; from: string; at: string }

const mounts = async (process: string): Promise<Mount[]> =>
  (await readFile(`/proc/${process}/mountinfo`, "utf8").catch(() => "")).split("\n").filter(Boolean).map((line) => {
    const [, , device, from, at] = line.split(" ").map((field) => field.replace(/\\([0-7]{3})/g, (_, octal: string) => String.fromCharCode(parseInt(octal, 8))));
    return { device: device!, from: from!, at: at! };
  });

const within = (path: string, folder: string) => path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

async function usedOnLinux(real: string, name: string): Promise<boolean> {
  const own = await mounts("self");
  if (own.some(({ at }) => within(at, real))) return true;
  const disk = own.filter(({ at }) => within(real, at)).sort((a, b) => a.at.length - b.at.length).at(-1);
  const onDisk = disk && posix.join(disk.from, posix.relative(disk.at, real));
  const shown = ({ device, from }: Mount) => device === disk?.device && within(from, onDisk!);
  const seen = new Set<string>();
  for (const pid of (await readdir("/proc")).filter((entry) => /^\d+$/.test(entry))) {
    if ((await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")).includes(name)) return true;
    const files = await readdir(`/proc/${pid}/fd`).catch(() => []);
    const targets = await Promise.all([`/proc/${pid}/cwd`, `/proc/${pid}/exe`, ...files.map((file) => `/proc/${pid}/fd/${file}`)].map((link) => readlink(link).catch(() => "")));
    if (targets.some((target) => within(target, real) || target.includes(name))) return true;
    const space = await readlink(`/proc/${pid}/ns/mnt`).catch(() => pid);
    if (!seen.has(space) && (await mounts(pid)).some(shown)) return true;
    seen.add(space);
  }
  return false;
}

function listed(program: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string | undefined> {
  return new Promise((done) => {
    const child = execFile(program, args, { windowsHide: true, maxBuffer: 256 * 1024 * 1024, timeout: 60_000, env: { ...process.env, ...env } }, (error, output) => done(error?.killed || !output ? undefined : output));
    child.stdin?.end();
  });
}

async function usedOnMac(real: string, name: string): Promise<boolean> {
  const [open, commands] = await Promise.all([
    listed("/usr/sbin/lsof", ["-w", "-n", "-P", "-Fn"], { LC_ALL: "en_US.UTF-8" }),
    listed("/bin/ps", ["-A", "-ww", "-o", "command="], { LC_ALL: "en_US.UTF-8" }),
  ]);
  return !open || !commands || commands.includes(name) || open.split("\n").some((line) => line.startsWith("n") && within(line.slice(1), real));
}

const WINDOWS_NAMED = "$p = $env:TAKO_FOLDER; $n = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($p, [StringComparison]::OrdinalIgnoreCase) -ge 0 }); \"named=$($n.Count)\"";

async function namedOnWindows(name: string): Promise<boolean> {
  const answer = await listed("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_NAMED], { TAKO_FOLDER: name });
  return answer?.trim() !== "named=0";
}
