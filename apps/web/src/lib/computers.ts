import { useEffect, useState } from "react";

import { useDeviceApi } from "@/lib/other-device";
import type { ComputersView, WireComputer } from "../../../../packages/shared/computers";

export function useComputers(pollMs?: number): [WireComputer[] | null, (computers: WireComputer[]) => void] {
  const [computers, setComputers] = useState<WireComputer[] | null>(null);
  const api = useDeviceApi();
  useEffect(() => {
    let live = true;
    const read = () => void api<ComputersView>("/api/computers", { background: true }).then((view) => { if (live) setComputers(view.computers); }, () => {});
    read();
    const timer = pollMs ? setInterval(read, pollMs) : undefined;
    return () => { live = false; clearInterval(timer); };
  }, [api, pollMs]);
  return [computers, setComputers];
}
