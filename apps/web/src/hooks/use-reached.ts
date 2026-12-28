import { useEffect, useState } from "react";

export const STATUS_MOUNT_MS = { min: 550, max: 1200 } as const;

export function useReached(at: number | null): boolean {
  const [, wake] = useState(0);
  const reached = at !== null && Date.now() >= at;
  useEffect(() => {
    if (at === null || reached) return;
    const timer = setTimeout(() => wake((tick) => tick + 1), Math.max(0, at - Date.now()));
    return () => clearTimeout(timer);
  }, [at, reached]);
  return reached;
}
