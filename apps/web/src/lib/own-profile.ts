import { api, type ConfigStatus } from "@/state/store";
import { isMessengerPlatform } from "../../../../packages/shared/messengers";

export type OwnProfile = NonNullable<ConfigStatus["profile"]>;

/** Settings → Profile on a Team Cloud: the signed-in person's own profile (PUT /api/me, open to every member). The
 * address is their sign-in's and never changes here. Elsewhere Settings → Profile is the server's one profile. */
export function saveTeamProfile(patch: Partial<Pick<OwnProfile, "name" | "aboutMe" | "avatarUrl">>): Promise<OwnProfile> {
  return api<OwnProfile>("/api/me", { method: "PUT", body: JSON.stringify(patch), timeoutMs: 10_000 });
}

export function otherSpeaker(message: { role: string; via?: string; sender?: { name: string; id?: string } }, teamViewerId: string | null): string | null {
  if (message.role === "user" && isMessengerPlatform(message.via)) return message.sender?.name.trim() || null;
  if (!teamViewerId || message.role !== "user" || !message.sender?.id || message.sender.id === teamViewerId) return null;
  return message.sender.name.trim() || null;
}
