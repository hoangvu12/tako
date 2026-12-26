import { useEffect, useState } from "react";
import { api } from "@/state/store";
import { t } from "@/lib/i18n";

export interface UpdateDigest { kind: "updated" | "rolled_back"; version: string; at: number }

export function useUpdateDigest(): { line: string; seen: () => void } | null {
  const [digest, setDigest] = useState<UpdateDigest | null>(null);
  useEffect(() => {
    let active = true;
    void api<{ digest: UpdateDigest | null }>("/api/updates/digest", { background: true })
      .then(answer => {
        if (!active || !answer.digest) return;
        if (answer.digest.kind === "updated") void api("/api/updates/digest/seen", { method: "POST", body: "{}" }).catch(() => {});
        else if (answer.digest.kind === "rolled_back") setDigest(answer.digest);
      }, () => {});
    return () => { active = false; };
  }, []);
  if (!digest) return null;
  return { line: t("updates.rolledBack"), seen: () => { setDigest(null); void api("/api/updates/digest/seen", { method: "POST", body: "{}" }).catch(() => {}); } };
}
