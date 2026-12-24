import { useEffect, useState } from "react";

import { api } from "@/state/store";
import type { HomeView } from "../../../../packages/shared/home";

export function useHome(): string | null | undefined {
  const [home, setHome] = useState<string | null>();
  useEffect(() => {
    let live = true;
    void api<HomeView>("/api/home").then((view) => { if (live) setHome(view.home); }, () => {});
    return () => { live = false; };
  }, []);
  return home;
}
