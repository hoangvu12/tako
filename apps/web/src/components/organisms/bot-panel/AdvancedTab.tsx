import { useEffect, useRef, useState } from "react";

import type { JobRef } from "@/state/server-data/known-jobs";
import { useStore, type Bot } from "@/state/store";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { openBotSettings } from "@/lib/open-settings";
import { wakeSystemControls } from "@/lib/system-control";
import { VoiceChatCard } from "./DetailsTab";
import { LibrarySection } from "./LibraryTab";
import { FilesSection, useFiles } from "@/components/organisms/documents/FilesSection";
import { takePanelModalRequest, usePanelModalRequest, type SheetPage } from "@/components/organisms/bot-panel/modals/panel-modal";
import type { SimplePageId } from "./page-registry";
import { PanelSections } from "@/components/molecules/RowGroup";
import { SettingsPage } from "./SettingsPage";
import { PanelModal } from "@/components/organisms/bot-panel/modals/PanelModals";
import { usePanelLink } from "./panel-link";
import { phoneApp } from "@/lib/store-app";
import { PhoneSettingsPage } from "./PhoneSettingsPage";

let linkAlreadyOpened = -1;

export function AdvancedTab({ bot, derived, onOpen }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  onOpen: (page: SimplePageId) => void;
}) {
  const { dispatch } = useStore();
  const request = usePanelModalRequest();
  const link = usePanelLink();
  const files = useFiles(bot, onOpen);
  const [phonePage, setPhonePage] = useState<SheetPage | null>(null);
  const lastPhonePage = useRef<SheetPage | null>(null);
  if (phonePage) lastPhonePage.current = phonePage;
  const [phoneJob, setPhoneJob] = useState<JobRef>();
  const openOnPhone = (page: SheetPage, job?: JobRef) => {
    wakeSystemControls();
    setPhoneJob(job);
    setPhonePage(page);
  };
  const closeOnPhone = () => {
    setPhonePage(null);
    if (phoneJob) dispatch({ type: "toggleSettings", open: false });
  };
  const openPage = (page: SheetPage) => phoneApp() ? openOnPhone(page) : dispatch(openBotSettings({ id: bot.id, row: page }));

  useEffect(() => {
    if (!request) return;
    takePanelModalRequest(request);
    const linkNonce = link?.nonce ?? 0;
    if (linkNonce !== 0 && linkNonce === linkAlreadyOpened) return;
    linkAlreadyOpened = linkNonce;
    if (phoneApp()) openOnPhone(request.page, request.job);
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
        <PhoneSettingsPage open={Boolean(phonePage)} pageId={shownPage} onClose={closeOnPhone}>
          <PanelModal page={shownPage} bot={bot} derived={derived} job={phoneJob} onClose={closeOnPhone} />
        </PhoneSettingsPage>
      )}
    </PanelSections>
  );
}
