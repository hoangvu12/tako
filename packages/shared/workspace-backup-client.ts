// Exact app-owned browser state that belongs in an encrypted full backup.
// Never include cookies, authentication tokens, connection caches or unknown keys.
export const WORKSPACE_BACKUP_CLIENT_KEYS = [
  "tako-drafts",
  "tako-draft-attachments",
  "tako-draft-send-ids",
  "tako-draft-channel-modes",
  "tako-skin",
  "tako-show-threads",
  "tako-show-run-card",
  "tako-send-key",
  "tako-color-user-bubbles",
  "tako-chat-width",
  "tako.sidebarDensity",
  "tako.sidebarToolsLayout",
  "tako.sidebarCollapsedSections.v1",
  "tako.sidebarSectionOrder.v1",
  "tako-analytics-opt-out",
] as const;

export type WorkspaceBackupClientState = Partial<Record<(typeof WORKSPACE_BACKUP_CLIENT_KEYS)[number], string>>;
