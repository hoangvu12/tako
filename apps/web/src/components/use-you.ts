import { useEffect, useState } from "react";

import { profileForSession, readSessionState, type SessionState } from "@/lib/session";
import { useStore } from "@/state/store";
import { personFace, profileInitials, type PersonFace } from "./SidebarProfileMenu";

type You = { initials: string; avatarUrl?: string; face?: PersonFace };

let knownSession: SessionState | null = null;
let knownComputer: string | null | undefined;

/** The person's own face: the sidebar's own "you", else this computer's name, else nobody. */
export function useYou(): You | null {
  const { state } = useStore();
  const [session, setSession] = useState<SessionState | null>(knownSession);
  const [computer, setComputer] = useState<string | null | undefined>(knownComputer);
  useEffect(() => {
    if (knownSession) return;
    let active = true;
    void readSessionState().then((next) => {
      knownSession = next;
      if (active) setSession(next);
    });
    return () => { active = false; };
  }, []);
  const profile = profileForSession(state.config?.profile, session);
  const nameless = !profile?.name?.trim() && !profile?.email?.trim();
  useEffect(() => {
    const bridge = window.takoDesktop?.desktopProfile;
    if (!nameless || knownComputer !== undefined || !bridge) return;
    let active = true;
    void (async () => {
      const full = (await bridge.systemName().catch(() => null))?.trim();
      const login = full ? null : (await bridge.loginName?.().catch(() => null))?.trim();
      knownComputer = full || login || null;
      if (active) setComputer(knownComputer);
    })();
    return () => { active = false; };
  }, [nameless]);
  const face = personFace(profile);
  if (!nameless || face) return { initials: profileInitials(profile), ...(profile?.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}), ...(face ? { face } : {}) };
  return computer ? { initials: computer[0]!.toUpperCase() } : null;
}
