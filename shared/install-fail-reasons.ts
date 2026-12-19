/** why an AI engine's install on this computer failed; "conflict" is the person's own copy of that AI running beside it */
export const INSTALL_FAIL_REASONS = ["network", "checksum", "disk", "conflict", "blocked", "permission", "timeout", "start", "unsupported", "other"] as const;
export type InstallFailReason = (typeof INSTALL_FAIL_REASONS)[number];
