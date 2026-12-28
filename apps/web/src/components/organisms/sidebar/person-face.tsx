import { useEffect, useState, type ReactNode } from "react";

import { InitialsAvatar } from "@/components/atoms/Avatar";
import { UserFace } from "@/components/atoms/UserAvatar";
import { UserRound } from "@/icons";
import { t } from "@/lib/i18n";

export type PersonFace = { id: string; avatarUrl?: string; avatar?: string };

export function personFace(profile: { name?: string; email?: string; avatarUrl?: string } | undefined): PersonFace | null {
  const seed = profile?.email?.trim().toLowerCase() || profile?.name?.trim() || profile?.avatarUrl;
  return seed ? { id: seed, ...(profile?.avatarUrl ? { avatarUrl: profile.avatarUrl, avatar: "photo" } : {}) } : null;
}

export function ProfileFace({ face, initials, size, fallback, fontSize, className }: { face: PersonFace | null; initials: string; size: number; fallback?: ReactNode; fontSize?: number; className?: string }) {
  if (face) return <UserFace account={face} size={size} className="inset-ring inset-ring-ink/[0.08]" />;
  const nameless = initials === "?" ? <UserRound size={Math.round(size * 0.5)} strokeWidth={1.75} aria-hidden /> : undefined;
  return <InitialsAvatar initials={initials} size={size} fallback={fallback ?? nameless} fontSize={fontSize} className={className} />;
}

export function profileInitials(profile?: { name?: string; email?: string }): string {
  const name = profile?.name?.trim();
  if (name) {
    const words = name.split(/\s+/);
    return words
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("");
  }
  const email = profile?.email?.trim();
  return email ? email[0]!.toUpperCase() : "?";
}

export function useComputerName(enabled: boolean): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const bridge = window.takoDesktop?.desktopProfile;
    if (!enabled || !bridge) return;
    let active = true;
    void (async () => {
      const full = (await bridge.systemName().catch(() => null))?.trim();
      const login = full ? null : (await bridge.loginName?.().catch(() => null))?.trim();
      if (active) setName(full || login || null);
    })();
    return () => { active = false; };
  }, [enabled]);
  return enabled ? name : null;
}

export function profileLabel(profile?: { name?: string; email?: string }): string {
  return profile?.name?.trim() || profile?.email?.trim() || t("sidebar.profile.you");
}
