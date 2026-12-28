import { useEffect, useRef, useState } from "react";

import { useStore, type Bot } from "@/state/store";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { openBotSettings } from "@/lib/open-settings";
import { wakeSystemControls } from "@/lib/system-control";
import { VoiceChatCard } from "./DetailsTab";
import { LibrarySection } from "./LibraryTab";
import { FilesSection, useFiles } from "@/components/organisms/documents/FilesSection";
import { takePanelModalRequest, usePanelModalRequest, type SheetPage } from "@/components/organisms/bot-panel/modals/panel-modal";
import type { SimplePageId } from "./page-registry";
import { PanelSections } from "@/components/molecules/ListRows";
import { SettingsPage } from "./SettingsPage";
import { PanelModal } from "@/components/organisms/bot-panel/modals/PanelModals";
import { usePanelLink } from "./panel-link";
import { phoneApp } from "@/lib/store-app";
import { PhoneSettingsPage } from "./PhoneSettingsPage";

// a link opens Settings once: a panel drawn again for the same link (it reads the link as it mounts) must not reopen it
let openedForLink = -1;

/** Every native per-bot feature Grok's Details tab has no room for, in Grok's list language: what the bot made, its voice
 * chat, the bot's own rows (each opening Settings' Bots page on this bot, at that row's page) and its rare actions. A deep link to one of those pages lands in Settings there. */
export function AdvancedTab({ bot, derived, onOpen }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  onOpen: (page: SimplePageId) => void;
}) {
  const { dispatch } = useStore();
  const request = usePanelModalRequest();
  const link = usePanelLink();
  const files = useFiles(bot, onOpen);
  // the phone has no Settings window: every bot-settings page opens over the profile in the same sheet style
  const [phonePage, setPhonePage] = useState<SheetPage | null>(null);
  const lastPhonePage = useRef<SheetPage | null>(null);
  if (phonePage) lastPhonePage.current = phonePage;
  const openOnPhone = (page: SheetPage) => {
    wakeSystemControls();
    setPhonePage(page);
  };
  const openPage = (page: SheetPage) => phoneApp() ? openOnPhone(page) : dispatch(openBotSettings({ id: bot.id, row: page }));

  useEffect(() => {
    if (!request) return;
    takePanelModalRequest(request);
    const linkNonce = link?.nonce ?? 0;
    if (linkNonce !== 0 && linkNonce === openedForLink) return;
    openedForLink = linkNonce;
    if (phoneApp()) openOnPhone(request.page);
    else dispatch(openBotSettings({ id: bot.id, row: request.page }));
  }, [request, link, bot.id, dispatch]);

  const shownPage = phonePage ?? lastPhonePage.current;

  return (
    <PanelSections data-panel-tabpanel="advanced">
      <FilesSection bot={bot} files={files} onOpen={onOpen} />
      <LibrarySection bot={bot} onOpen={onOpen} quietWhenEmpty={Boolean(files.documents?.length || files.expected) || phoneApp()} />
      <VoiceChatCard bot={bot} patch={derived.patch} />
      <SettingsPage bot={bot} derived={derived} onOpen={openPage} />
      {shownPage && (
        <PhoneSettingsPage open={Boolean(phonePage)} pageId={shownPage} onClose={() => setPhonePage(null)}>
          <PanelModal page={shownPage} bot={bot} derived={derived} onClose={() => setPhonePage(null)} />
        </PhoneSettingsPage>
      )}
    </PanelSections>
  );
}
