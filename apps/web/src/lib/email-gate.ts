import { savedHere } from "@/lib/saved";

const GATE_KEY = "dusk-email-gate";
export function emailGateDone(): boolean {
  try {
    return Boolean(savedHere().getItem(GATE_KEY));
  } catch {
    return false;
  }
}

export function setEmailGateDone(status: "submitted" | "skipped"): void {
  try {
    savedHere().setItem(GATE_KEY, status);
  } catch {}
}
