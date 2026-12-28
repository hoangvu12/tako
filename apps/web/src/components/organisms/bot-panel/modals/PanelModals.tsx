import type { Bot } from "@/state/store";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { JobsSheet } from "@/components/organisms/jobs/JobsSheet";
import type { JobRef } from "@/state/server-data/known-jobs";
import { SkillsSheet } from "@/components/organisms/skills/SkillsSheet";
import { BackupsModal } from "@/components/organisms/settings/BackupsModal";
import { ChatAppsModal } from "@/components/organisms/connect-apps/ChatAppsModal";
import { FolderModal } from "./FolderModal";
import { InstructionsModal } from "./InstructionsModal";
import { MemoryModal } from "./MemoryModal";
import type { SheetPage } from "./panel-modal";
import { IdentityModal, PermissionsModal, ToolsModal } from "./SectionModals";

export function PanelModal({ page, bot, derived, job, onClose }: {
  page: SheetPage;
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  job?: JobRef;
  onClose: () => void;
}) {
  switch (page) {
    case "instructions":
      return <InstructionsModal bot={bot} derived={derived} onClose={onClose} />;
    case "memory":
      return <MemoryModal bot={bot} derived={derived} />;
    case "skills":
      return <SkillsSheet bot={bot} derived={derived} />;
    case "jobs":
      return <JobsSheet bot={bot} only={job} onClose={onClose} />;
    case "identity":
      return <IdentityModal bot={bot} derived={derived} onClose={onClose} />;
    case "tools":
      return <ToolsModal bot={bot} derived={derived} onClose={onClose} />;
    case "permissions":
      return <PermissionsModal bot={bot} derived={derived} onClose={onClose} />;
    case "chatApps":
      return <ChatAppsModal bot={bot} />;
    case "folder":
      return <FolderModal bot={bot} onClose={onClose} />;
    case "backups":
      return <BackupsModal bot={bot} derived={derived} onClose={onClose} />;
  }
}
