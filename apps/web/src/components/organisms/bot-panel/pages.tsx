import type { ReactNode } from "react";
import type { Bot } from "@/state/store";
import { BotRoutines } from "@/components/organisms/routines/BotRoutines";
import { FilesPage } from "@/components/organisms/documents/FilesSection";
import { useOpenDocument } from "@/components/organisms/documents/document-data";
import { DocumentPage } from "@/components/organisms/documents/DocumentPage";
import { LibraryPage } from "./LibraryTab";
import type { PanelPage } from "./page-registry";

export function PageBody({ page, bot, onOpen }: { page: PanelPage; bot: Bot; onOpen: (page: PanelPage) => void }): ReactNode {
  switch (page) {
    case "routines":
      return <BotRoutines bot={bot} label={false} />;
    case "library":
      return <LibraryPage bot={bot} />;
    case "files":
      return <FilesPage bot={bot} onOpen={onOpen} />;
    case "document":
      return <OpenedDocument bot={bot} />;
  }
}

function OpenedDocument({ bot }: { bot: Bot }) {
  const opened = useOpenDocument();
  const id = opened?.botId === bot.id ? opened.id : null;
  return <DocumentPage key={id} bot={bot} id={id} />;
}
