import type { ReactNode } from "react";
import type { Bot } from "@/state/store";
import { BotRoutines } from "../routines/BotRoutines";
import { LibraryPage } from "./LibraryTab";
import { FilesPage } from "../documents/FilesSection";
import { useOpenDocument } from "../documents/document-data";
import { DocumentPage } from "../documents/DocumentPage";
import type { SimplePageId } from "./page-registry";

export function PageBody({ page, bot, onOpen }: { page: SimplePageId; bot: Bot; onOpen: (page: SimplePageId) => void }): ReactNode {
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
  return <DocumentPage bot={bot} id={opened?.botId === bot.id ? opened.id : null} />;
}
