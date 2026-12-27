
const ASKED_FIELDS = ["command", "cwd", "reason", "grantRoot", "changes", "fileChanges", "permissions", "additionalPermissions", "networkApprovalContext"];

export const whatCodexAsks = (params: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(ASKED_FIELDS.flatMap((name) => params[name] === undefined || params[name] === null ? [] : [[name, params[name]]]));

/** RequestPermissionProfile uses null for permission families that were not
 * requested; GrantedPermissionProfile requires those keys to be absent. */
export function grantedPermissions(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(([, value]) => value !== null && value !== undefined),
  );
}

export function additionalPermissionSummary(permissions: unknown, reason: unknown): string {
  const requested = grantedPermissions(permissions);
  const exact = JSON.stringify(requested);
  const prefix = typeof reason === "string" && reason.trim() ? `${reason.trim()}: ` : "";
  return `${prefix}Requested permissions: ${exact}`;
}
