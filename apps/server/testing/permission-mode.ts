import type { PermissionMode } from "../../../packages/shared/permissions.ts";

const MODES = { auto: "auto", full: "full", supervised: "supervised" } as const satisfies Record<string, PermissionMode>;

export type TestMode = keyof typeof MODES;

export const savedMode = (mode: TestMode) => ({ mode: MODES[mode] });

export const startIn = (mode: TestMode) => ({ TAKO_DEFAULT_PERMISSION_MODE: MODES[mode] });

export async function setMode(serverUrl: string, mode: TestMode, signInToken?: string): Promise<void> {
  const response = await fetch(`${serverUrl}/api/config`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin: serverUrl, "sec-fetch-site": "same-origin", ...(signInToken && { authorization: `Bearer ${signInToken}` }) },
    body: JSON.stringify({ permissions: savedMode(mode) }),
  });
  if (!response.ok) throw new Error(`the server did not take the permission mode ${mode}: ${response.status} ${await response.text()}`);
}
