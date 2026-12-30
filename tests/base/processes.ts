import { readdirSync, readFileSync } from "node:fs";

export interface Running { pid: number; parent: number; startedAt: string; command: string }

const IS_GONE = ["Z", "X"];

function read(pid: string): Running[] {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8"), fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (IS_GONE.includes(fields[0]!)) return [];
    const command = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ").trim();
    return [{ pid: Number(pid), parent: Number(fields[1]), startedAt: fields[19]!, command }];
  } catch {
    return [];
  }
}

const everything = () => readdirSync("/proc").filter((name) => /^\d+$/.test(name)).flatMap(read);

export function familyOf(pid: number): Running[] {
  const all = everything(), family = all.filter((one) => one.pid === pid);
  for (const member of family) family.push(...all.filter(({ parent }) => parent === member.pid));
  return family;
}

export function stillRunning(processes: Running[]): Running[] {
  const now = everything();
  return processes.filter(({ pid, startedAt }) => now.some((one) => one.pid === pid && one.startedAt === startedAt));
}
