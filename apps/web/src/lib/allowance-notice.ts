import { useEffect, useState } from "react";
import { useRereadOn } from "@/lib/list-changes";
import { api } from "@/state/store";
import { whenServerHas } from "./server-compat";
import type { AllowanceReport } from "./spend";

const POLL_MS = 60_000;

function usePolled<T>(load: () => Promise<T>): [T | null, (next: T | null) => void] {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let active = true;
    const read = () => void load().then((next) => { if (active) setValue(next); }, () => { if (active) setValue(null); });
    read();
    const timer = setInterval(read, POLL_MS);
    window.addEventListener("focus", read);
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", read); };
  }, [load]);
  useRereadOn(["usage"], () => void load().then(setValue, () => setValue(null)));
  return [value, setValue];
}

const readNotice = () => whenServerHas("allowance", () => api<{ notice: "near" | "over" | null }>("/api/usage/allowance/notice", { background: true }));
const readAllowance = () => whenServerHas("allowance", () => api<AllowanceReport>("/api/usage/allowance", { background: true }));

export function useAllowanceNotice(): { level: "near" | "over"; seen: () => void } | null {
  const [answer, setAnswer] = usePolled(readNotice);
  if (!answer?.notice) return null;
  return { level: answer.notice, seen: () => { setAnswer({ notice: null }); void api("/api/usage/allowance/notice/seen", { method: "POST", body: "{}" }).catch(() => {}); } };
}

export function useLimitReached(): { report: AllowanceReport; update: (next: AllowanceReport) => void } | null {
  const [report, setReport] = usePolled(readAllowance);
  return report?.level === "over" ? { report, update: setReport } : null;
}
