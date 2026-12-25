export type InstallKind = "desktop" | "npm" | "git" | "unknown";

/** GET /api/updates/check for the current workspace. */
export interface UpdateCheck {
  current: string;
  install: InstallKind;
  latest?: string;
  available: boolean;
  releaseUrl?: string;
  command?: string;
  restart?: boolean;
  /** this server installs `latest` itself once no bot is working; `command` installs it now */
  automatic?: boolean;
}
