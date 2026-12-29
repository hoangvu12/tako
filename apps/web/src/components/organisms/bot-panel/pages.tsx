import type { ReactNode } from "react";
import type { Bot } from "@/state/store";
import { BotRoutines } from "@/components/organisms/routines/BotRoutines";
import type { PanelPage } from "./page-registry";

export function PageBody({ page, bot }: { page: PanelPage; bot: Bot }): ReactNode {
  switch (page) {
    case "routines":
      return <BotRoutines bot={bot} label={false} />;
  }
}
