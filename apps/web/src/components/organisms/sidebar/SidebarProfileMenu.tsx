import { useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";

import { Menu, MenuTrigger } from "@/components/molecules/Menu";
import { PhoneAppDialog } from "@/components/organisms/app-frame/lazy-screens";
import { AboutDialog } from "@/components/organisms/settings/AboutDialog";
import { UserRound } from "@/icons";
import { cn } from "@/lib/cn";
import { phoneAppEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import {
  connectPhoneEntry,
  currentPhonePairingTarget,
  loadPhonePairingAccess,
  phonePairingSettingsAction,
  type ConnectPhoneEntry,
  type PhonePairingAccess,
} from "@/lib/phone-pairing";
import { profileForSession, readSessionState, type SessionState } from "@/lib/session";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import type { WorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { personFace, ProfileFace, profileInitials, profileLabel, useComputerName } from "./person-face";
import { grokProfileMenuItems, phoneMenuItems, placeMenuItems, profileMenuItems } from "./profile-menu-items";
import type { AutomationNeedingYou } from "./SidebarFooterNav";
import { useSidebarPhoneConnected } from "./SidebarPhoneButton";
import { updateNoteworthy, useServerUpdateItem } from "./use-server-update-item";

function useConnectPhoneEntry(menuOpen: boolean): ConnectPhoneEntry | null {
  const target = currentPhonePairingTarget();
  const offered = phoneAppEnabled();
  const [access, setAccess] = useState<PhonePairingAccess | null>(null);
  useEffect(() => {
    if (!offered || target === "computer") return;
    let alive = true;
    void loadPhonePairingAccess().then((next) => {
      if (alive) setAccess(next);
    });
    return () => {
      alive = false;
    };
  }, [offered, target, menuOpen]);
  return offered ? connectPhoneEntry(target, access) : null;
}

export function accountLabel(name: string, { automationsNeedYou }: { automationsNeedYou: boolean }): string {
  return automationsNeedYou ? `${name} · ${t("sidebar.account.automationsNeedYou")}` : name;
}

export type AccountDot = "danger" | "accent";
const DOT_COLOR: Record<AccountDot, string> = { danger: "bg-danger", accent: "bg-accent" };

export function accountDot({ automationsNeedYou, update }: { automationsNeedYou: boolean; update: "failed" | "news" | null }): AccountDot | null {
  if (automationsNeedYou || update === "failed") return "danger";
  return update ? "accent" : null;
}

export interface Account {
  place: WorkspacePlace;
  needsYou: AutomationNeedingYou | null;
}

export function SidebarProfileMenu({ account, named = false, nameHidden = false }: { account?: Account; named?: boolean; nameHidden?: boolean }) {
  const { dispatch } = useStoreRef();
  const savedProfile = useStorePart((state) => state.config?.profile);
  const simple = account !== undefined;
  const phoneConnected = useSidebarPhoneConnected();
  const [menuOpen, setMenuOpen] = useState(false);
  const connectPhone = useConnectPhoneEntry(menuOpen);
  const update = useServerUpdateItem();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [phoneAppOpen, setPhoneAppOpen] = useState(false);
  const [session, setSession] = useState<SessionState | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    void readSessionState().then((state) => {
      if (active) setSession(state);
    });
    return () => { active = false; };
  }, []);

  const profile = profileForSession(savedProfile, session);
  const face = personFace(profile);
  const computer = useComputerName(simple && !profile?.name?.trim() && !profile?.email?.trim());
  const name = computer ?? profileLabel(profile);
  const phoneApp = phoneAppEnabled();

  const getApp = () => {
    if (connectPhone) setPhoneAppOpen(true);
    else dispatch(phonePairingSettingsAction());
  };
  const shared = {
    onShortcuts: () => {
      trigger.current?.focus();
      dispatch({ type: "toggleShortcuts", open: true });
    },
    onAbout: () => setAboutOpen(true),
  };
  const automation = account?.needsYou;
  const items = account ? grokProfileMenuItems({
    ...shared,
    onGetApp: phoneApp ? getApp : undefined,
    onSettings: () => dispatch({ type: "toggleAppSettings", open: true, section: "general" }),
    onNeedsYou: automation ? () => dispatch({ type: "openRoutine", routineId: automation.id, botId: automation.botId }) : undefined,
    places: placeMenuItems(account.place),
  }) : profileMenuItems({
    ...shared,
    phone: phoneApp ? phoneMenuItems({ entry: connectPhone, connected: phoneConnected, onConnect: getApp }) : [],
    update: update.item,
    onUsage: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }),
    onSettings: () => dispatch({ type: "toggleAppSettings" }),
  });
  const noteworthy = updateNoteworthy(update.phase);
  const needsYou = Boolean(automation);
  const initials = computer ? computer[0]!.toUpperCase() : profileInitials(profile);
  const nameless = simple && initials === "?" ? <UserRound size={18} strokeWidth={1.75} aria-hidden /> : undefined;
  const label = accountLabel(name, { automationsNeedYou: needsYou });
  const dot = accountDot({ automationsNeedYou: needsYou, update: noteworthy ? (update.phase === "error" ? "failed" : "news") : null });

  return (
    <>
      <Menu label={name} rows={items} side="top" align="start" onOpenChange={setMenuOpen}>
        <MenuTrigger
          ref={trigger}
          aria-label={label}
          title={named ? undefined : label}
          data-tour={account?.place.switchable ? "server-switcher" : undefined}
          className={simple && named ? cn("group/account flex max-w-full items-center rounded-full pe-1 text-[13px] leading-[18px] tracking-[0.015em] text-ink transition-[background-color,color,width,padding] duration-300 ease-[cubic-bezier(.2,0,0,1)] hover:text-ink-secondary aria-expanded:text-ink-secondary not-forced-colors:outline-none", nameHidden && "pe-0") : "group/acct flex shrink-0 rounded-full"}
        >
          {simple ? (<>
            <span
              data-sidebar-account="" data-morph="account"
              className={cn("relative flex size-10 items-center justify-center rounded-full", !named && "hover:bg-ink/[0.06] group-aria-expanded/acct:bg-ink/[0.06]")}
            >
              <ProfileFace face={face} initials={initials} size={face ? 36 : 40} fallback={nameless} fontSize={14} className="bg-composer leading-[14px] tracking-[-0.35px] text-ink-secondary inset-ring inset-ring-ink/[0.08] group-hover/acct:bg-[color-mix(in_srgb,var(--color-ink)_5%,var(--color-composer))] group-aria-expanded/acct:bg-[color-mix(in_srgb,var(--color-ink)_7%,var(--color-composer))]" />
              {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute -right-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-panel", DOT_COLOR[dot])} />}
            </span>
            {named && <span aria-hidden="true" data-sidebar-account-name="" className={cn("min-w-0 truncate text-[14px] font-medium leading-5 tracking-[0.01em] transition-[opacity,margin,max-width] ease-[cubic-bezier(.2,0,0,1)] motion-reduce:transition-none",
              nameHidden ? "ms-0 max-w-0 opacity-0 [transition-duration:150ms,300ms,300ms]" : "ms-2 max-w-[200px] opacity-100 [transition-delay:120ms,0ms,0ms] [transition-duration:150ms,300ms,300ms]")}>{name}</span>}
          </>) : (
            <span className="relative flex size-10 items-center justify-center rounded-full border border-hairline bg-card transition-colors hover:bg-raised/50 group-aria-expanded/acct:bg-raised!">
              <ProfileFace face={face} initials={initials} size={26} />
              {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute end-1 top-1 size-2.5 rounded-full ring-2 ring-app", DOT_COLOR[dot])} />}
            </span>
          )}
        </MenuTrigger>
      </Menu>
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <AnimatePresence>{phoneAppOpen && <PhoneAppDialog
        key="phone"
        onClose={() => setPhoneAppOpen(false)}
      />}</AnimatePresence>
    </>
  );
}
