import { useCallback, useEffect, useState, type ReactNode } from "react";

import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { ReplaceMainBot } from "@/components/organisms/settings/ReplaceMainBot";
import { useOpenWaits } from "@/state/server-data/open-waits";
import type { Bot } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { botConfirmProps, type BotConfirmKind } from "./ArchivedBotsPanel";
import { archiveBotWithNotice } from "./bot-archive";
import { askNewSection, askRename } from "./sidebar-requests";
import { BotMenu } from "./SidebarBotMenu";

const NO_BOTS: Bot[] = [];

export function currentArchivableBot(bots: readonly Bot[], id: string): Bot | undefined {
  const active = bots.filter((candidate) => !candidate.hidden);
  if (active.length <= 1) return undefined;
  return active.find((candidate) => candidate.id === id && !candidate.chiefOfStaff && !candidate.defaultBot);
}

export function SidebarBotWindows({ rail, drawerOpen, onCloseDrawer, children }: {
  rail: boolean;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  children: ReactNode;
}) {
  const store = useStoreRef();
  const [question, setQuestion] = useState<{ kind: BotConfirmKind; bot: Bot } | null>(null);
  const [replacingMain, setReplacingMain] = useState(false);
  const isAsking = question !== null;
  const bots = useStorePart((state) => (isAsking ? state.bots : NO_BOTS));
  const { value: open } = useOpenWaits();
  const automated = useStorePart((state) => isAsking && [...state.routines, ...state.webhooks].some((one) => one.enabled && one.botId === question.bot.id));
  const pauses = automated || (isAsking && Boolean(open?.waits.some((wait) => wait.botId === question.bot.id)));
  const cancel = useCallback(() => setQuestion(null), []);

  useEffect(() => {
    if (!drawerOpen || isAsking) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseDrawer(); };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [drawerOpen, onCloseDrawer, isAsking]);

  const archive = (bot: Bot) => {
    const { bots, selectedId } = store.state();
    void archiveBotWithNotice(bot, { bots, selectedId, dispatch: store.dispatch });
  };
  const askToArchive = ({ id }: Bot) => {
    const bot = currentArchivableBot(store.state().bots, id);
    if (bot) setQuestion({ kind: "archive", bot });
  };

  return (
    <>
      <BotMenu
        onArchive={askToArchive}
        onReplaceMain={() => setReplacingMain(true)}
        onDelete={(bot) => setQuestion({ kind: "delete", bot })}
        onRename={rail ? undefined : askRename}
        onNewSection={rail ? undefined : askNewSection}
      >
        {children}
      </BotMenu>
      <ReplaceMainBot open={replacingMain} onClose={() => setReplacingMain(false)} />
      <ConfirmDialog
        {...botConfirmProps(question, bots, pauses, {
          archive: ({ id }) => {
            setQuestion(null);
            const bot = currentArchivableBot(store.state().bots, id);
            if (bot) archive(bot);
          },
          remove: (bot) => { setQuestion(null); store.dispatch({ type: "deleteBot", botId: bot.id }); },
          archiveInstead: (chief) => { setQuestion(null); archive(chief); },
        })}
        onCancel={cancel}
      />
    </>
  );
}
