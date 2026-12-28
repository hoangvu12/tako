import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import {
  Check,
  FileText,
  Cloud,
  Gauge,
  Info,
  Keyboard,
  Laptop,
  Loader2,
  RefreshCw,
  Settings as SettingsIcon,
  Smartphone,
  UserRound,
} from "@/icons";

import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { canSaveLogs, saveLogs } from "@/lib/trail";
import { devToolsShown } from "@/lib/bots-elsewhere";
import { openStartFresh } from "@/components/organisms/settings/StartFresh";
import { GROK_FOCUS } from "@/components/atoms/SidebarSimpleTop";
import { InitialsAvatar } from "@/components/atoms/Avatar";
import { UserFace } from "@/components/atoms/UserAvatar";
import { AboutDialog } from "@/components/organisms/settings/AboutDialog";
import { PhoneAppDialog } from "@/components/organisms/app-frame/lazy-screens";
import { CloudTile } from "@/components/organisms/computers/cloud-buy-parts";
import type { WorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { useAutomationNeedingYou, type AutomationNeedingYou } from "./SidebarFooterNav";
import { SidebarPopoverMenu, type SidebarMenuItem } from "@/components/molecules/SidebarPopoverMenu";
import { ShortcutHint } from "@/components/atoms/ShortcutHint";
import { useSidebarPhoneConnected } from "./SidebarPhoneButton";
import { useUpdateCheck } from "@/state/server-data/updates";
import { useStore } from "@/state/store";
import { serverCheckPhase, serverUpdateRow, type ServerUpdateCheck, type ServerUpdatePhase } from "@/lib/server-update";
import { cloudColor } from "@/lib/cloud-look";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { appVersion, openExternalLink } from "@/lib/app-links";
import { useOtherServerName } from "@/lib/other-server";
import { showsOtherServer } from "@/components/organisms/settings/AppVersionRow";
import type { AppUpdateBridge } from "../../../../../desktop/app-update.mjs";
import { profileForSession, readSessionState, type SessionState } from "@/lib/session";
import {
  connectPhoneEntry,
  currentPhonePairingTarget,
  loadPhonePairingAccess,
  phonePairingSettingsAction,
  type ConnectPhoneEntry,
  type PhonePairingAccess,
} from "@/lib/phone-pairing";
import { phoneAppEnabled } from "@/lib/feature-flags";
import { friendlyError } from "@/lib/plain-error";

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

function UpdateIcon({ phase }: { phase: ServerUpdatePhase }) {
  if (phase === "checking") return <Loader2 size={18} className="animate-spin" />;
  if (phase === "up-to-date") return <Check size={18} />;
  return <RefreshCw size={18} />;
}

export function updateNoteworthy(phase: ServerUpdatePhase): boolean {
  return phase !== "idle" && phase !== "up-to-date" && phase !== "checking";
}

interface UpdateEntry {
  item: SidebarMenuItem;
  phase: ServerUpdatePhase;
  label: string;
  check?: ServerUpdateCheck | null;
}

async function ownAppUpdater(): Promise<AppUpdateBridge | null> {
  const bridge = window.takoDesktop?.appUpdate;
  if (!bridge?.download || showsOtherServer()) return null;
  const state = await bridge.state().catch(() => null);
  return state?.mode === "self" ? bridge : null;
}

const UP_TO_DATE_SHOWN_MS = 3_000;

export function useServerUpdateItem({ isOwnPage = false } = {}): UpdateEntry {
  const [ownCheck, setOwnCheck] = useState<{ phase: ServerUpdatePhase; error?: unknown }>({ phase: "idle" });
  const [usesServerCheck, setUsesServerCheck] = useState(isOwnPage);
  const [isAsking, setIsAsking] = useState(false);
  const [isUpToDateOld, setIsUpToDateOld] = useState(false);
  const otherServer = useOtherServerName();
  const { value: check, failed, whyFailed, askAgain } = useUpdateCheck(usesServerCheck);

  const serverPhase = failed ? "error" : check ? serverCheckPhase(check) : "checking";
  const phaseNow = isAsking ? "checking" : usesServerCheck ? serverPhase : ownCheck.phase;
  const phase = phaseNow === "up-to-date" && isUpToDateOld && !isOwnPage ? "idle" : phaseNow;
  useEffect(() => {
    if (phase !== "up-to-date") return;
    const timer = setTimeout(() => setIsUpToDateOld(true), UP_TO_DATE_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const lookForUpdate = async () => {
    const own = await ownAppUpdater();
    if (!own) return usesServerCheck ? askAgain() : setUsesServerCheck(true);
    setUsesServerCheck(false);
    await own.download?.();
    const state = await own.state();
    setOwnCheck({ phase: state.ready || state.available || state.manual ? "idle" : "up-to-date" });
  };
  const row = serverUpdateRow(phase, check, appVersion(), otherServer);
  const error = phase === "error" ? friendlyError(usesServerCheck ? whyFailed : ownCheck.error) : "";
  return {
    phase, check, label: row.label,
    item: {
      key: "update", label: row.label,
      subtitle: error || row.subtitle,
      icon: <UpdateIcon phase={phase} />,
      disabled: phase === "checking",
      keepOpen: true,
      attention: phase === "available" || phase === "reload" || phase === "error",
      attentionTone: phase === "error" ? "danger" : "accent",
      onSelect: () => {
        if (phase === "available" && check?.releaseUrl) return void openExternalLink(check.releaseUrl);
        if (phase === "reload") return window.location.reload();
        setIsAsking(true);
        setIsUpToDateOld(false);
        void lookForUpdate()
          .catch((cause: unknown) => setOwnCheck({ phase: "error", error: cause }))
          .finally(() => setIsAsking(false));
      },
    },
  };
}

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

export function phoneMenuItems({
  entry,
  connected,
  onConnect,
}: {
  entry: ConnectPhoneEntry | null;
  connected: boolean;
  onConnect: () => void;
}): SidebarMenuItem[] {
  if (!entry) return [];
  return [{
    key: "connect-phone",
    label: t("sidebar.menu.connectPhone"),
    subtitle: t(entry.subtitleKey),
    icon: <Smartphone size={18} />,
    trailing: entry.target === "computer" && connected ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" /> : undefined,
    onSelect: onConnect,
  } satisfies SidebarMenuItem];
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

export function placeMenuItems(place: Pick<WorkspacePlace, "current" | "openMenu" | "switchable">): SidebarMenuItem[] {
  if (!place.switchable) return [];
  const here = <Check size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" />;
  const current = place.current;
  const icon = cloudColor(current?.color) ? <CloudTile color={current?.color} size={16} />
    : current?.local === false ? <Cloud size={16} /> : <Laptop size={16} />;
  return current ? [{ key: "place", label: current.name, icon, trailing: here, onSelect: place.openMenu }] : [];
}

export function profileMenuItems({
  phone,
  update,
  onUsage,
  onSettings,
  onShortcuts,
  onAbout,
}: {
  phone: SidebarMenuItem[];
  update: SidebarMenuItem;
  onUsage: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
}): SidebarMenuItem[] {
  const local: SidebarMenuItem[] = [
    ...(canSaveLogs() ? [{ key: "save-logs", label: t("settings.logs.save"), icon: <FileText size={18} />, onSelect: () => void saveLogs().catch(() => {}) } satisfies SidebarMenuItem] : []),
    {
      key: "shortcuts",
      label: t("sidebar.menu.shortcuts"),
      icon: <Keyboard size={18} />,
      trailing: <ShortcutHint id="shortcuts-cheat-sheet" />,
      onSelect: onShortcuts,
    },
    { key: "about", label: t("sidebar.menu.about"), icon: <Info size={18} />, onSelect: onAbout },
    ...devItems(<Icon name="code" size={18} />),
  ];
  const usageItem: SidebarMenuItem = {
    key: "usage",
    label: t("settings.section.usage"),
    icon: <Gauge size={18} />,
    onSelect: onUsage,
  };
  const settings: SidebarMenuItem = { key: "settings", label: t("sidebar.menu.settings"), icon: <SettingsIcon size={18} />, onSelect: onSettings };
  return [usageItem, ...phone, ...local, settings, update];
}

function devItems(icon: ReactNode): SidebarMenuItem[] {
  return devToolsShown() ? [{ key: "dev-fresh-install", label: t("startFresh.devMenu"), icon, separatorBefore: true, onSelect: openStartFresh }] : [];
}

export function grokProfileMenuItems({ onGetApp, onShortcuts, onAbout, onSettings, onNeedsYou, places }: {
  onNeedsYou?: () => void;
  onGetApp?: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  onSettings: () => void;
  places: SidebarMenuItem[];
}): SidebarMenuItem[] {
  const icon = (name: IconName) => <Icon name={name} size={14} />;
  const menu: SidebarMenuItem[] = [
    ...(onGetApp ? [{ key: "mobile", label: t("sidebar.menu.connectPhone"), icon: icon("device-mobile"), onSelect: onGetApp } satisfies SidebarMenuItem] : []),
    { key: "shortcuts", label: t("sidebar.menu.shortcuts"), icon: icon("keyboard"), onSelect: onShortcuts },
    ...(canSaveLogs() ? [{ key: "save-logs", label: t("settings.logs.save"), icon: icon("file-list"), onSelect: () => void saveLogs().catch(() => {}) } satisfies SidebarMenuItem] : []),
    { key: "about", label: t("sidebar.menu.about"), icon: icon("info"), onSelect: onAbout },
    ...devItems(icon("code")),
    { key: "settings", label: t("sidebar.menu.settings"), icon: icon("gear"), onSelect: onSettings },
  ];
  const needsYou: SidebarMenuItem[] = onNeedsYou ? [{ key: "needs-you", label: t("sidebar.account.automationsNeedYou"), icon: icon("alarm-clock"), attention: true, attentionTone: "danger", onSelect: onNeedsYou }] : [];
  return [needsYou, menu, places]
    .filter((group) => group.length > 0)
    .flatMap((group, at) => group.map((item, index) => (at > 0 && index === 0 ? { ...item, separatorBefore: true } : item)));
}

export interface ArchivedBots {
  count: number;
  open: () => void;
}

export interface SimpleAccount {
  place: WorkspacePlace;
  automationsNeedYou: boolean;
  needsYou?: AutomationNeedingYou | null;
  archived?: ArchivedBots;
}

export function useSimpleAccount(place: WorkspacePlace, archived?: ArchivedBots): SimpleAccount {
  const needsYou = useAutomationNeedingYou();
  return { place, automationsNeedYou: needsYou !== null, needsYou, archived };
}

export function SidebarProfileMenu({ simple: account, named = false, nameHidden = false }: {
  iconOnly?: boolean; circle?: boolean; simple?: SimpleAccount; named?: boolean;
  nameHidden?: boolean;
} = {}) {
  const { state, dispatch } = useStore();
  const simple = account !== undefined;
  const phoneConnected = useSidebarPhoneConnected();
  const [menuOpen, setMenuOpen] = useState(false);
  const connectPhone = useConnectPhoneEntry(menuOpen);
  const update = useServerUpdateItem();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [phoneAppOpen, setPhoneAppOpen] = useState(false);
  const [session, setSession] = useState<SessionState | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let active = true;
    void readSessionState().then((state) => {
      if (active) setSession(state);
    });
    return () => { active = false; };
  }, []);

  const profile = profileForSession(state.config?.profile, session);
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
      triggerRef.current?.closest("button")?.focus();
      dispatch({ type: "toggleShortcuts", open: true });
    },
    onAbout: () => setAboutOpen(true),
  };
  const items = account ? grokProfileMenuItems({
    ...shared,
    onGetApp: phoneApp ? getApp : undefined,
    onSettings: () => dispatch({ type: "toggleAppSettings", open: true, section: "general" }),
    onNeedsYou: account.needsYou ? () => {
      const { id, botId } = account.needsYou!;
      dispatch({ type: "openRoutine", routineId: id, botId });
    } : undefined,
    places: placeMenuItems(account.place),
  }) : profileMenuItems({
    ...shared,
    phone: phoneApp ? phoneMenuItems({ entry: connectPhone, connected: phoneConnected, onConnect: getApp }) : [],
    update: update.item,
    onUsage: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }),
    onSettings: () => dispatch({ type: "toggleAppSettings" }),
  });
  const noteworthy = updateNoteworthy(update.phase);
  const needsYou = account?.automationsNeedYou === true;
  const initials = computer ? computer[0]!.toUpperCase() : profileInitials(profile);
  const nameless = simple && initials === "?" ? <UserRound size={18} strokeWidth={1.75} aria-hidden /> : undefined;
  const label = accountLabel(name, { automationsNeedYou: needsYou });
  const dot = accountDot({ automationsNeedYou: needsYou, update: noteworthy ? (update.phase === "error" ? "failed" : "news") : null });

  return (
    <>
      <SidebarPopoverMenu
        onOpenChange={setMenuOpen}
        items={items}
        grok={simple}
        ariaLabel={name}
        triggerClassName={simple && named ? cn("group/account flex max-w-full items-center rounded-full pe-1 text-[13px] leading-[18px] tracking-[0.015em] text-ink transition-[background-color,color,width,padding] duration-300 ease-[cubic-bezier(.2,0,0,1)] hover:text-ink-secondary aria-expanded:text-ink-secondary", nameHidden && "pe-0", GROK_FOCUS) : "group/acct flex shrink-0 rounded-full"}
        triggerTitle={named ? undefined : label}
        triggerLabel={label}
        triggerTour={account?.place.switchable ? "server-switcher" : undefined}
        renderTrigger={({ open }) => simple ? (<>
          <span
            ref={triggerRef}
            data-sidebar-account="" data-morph="account"
            className={cn("relative flex size-10 items-center justify-center rounded-full", !named && (open ? "bg-ink/[0.06]" : "hover:bg-ink/[0.06]"))}
          >
            <ProfileFace face={face} initials={initials} size={face ? 36 : 40} fallback={nameless} fontSize={14} className="bg-composer leading-[14px] tracking-[-0.35px] text-ink-secondary inset-ring inset-ring-ink/[0.08] group-hover/acct:bg-[color-mix(in_srgb,var(--color-ink)_5%,var(--color-composer))] group-aria-expanded/acct:bg-[color-mix(in_srgb,var(--color-ink)_7%,var(--color-composer))]" />
            {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute -right-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-panel", DOT_COLOR[dot])} />}
          </span>
          {named && <span aria-hidden="true" data-sidebar-account-name="" className={cn("min-w-0 truncate text-[14px] font-medium leading-5 tracking-[0.01em] transition-[opacity,margin,max-width] ease-[cubic-bezier(.2,0,0,1)] motion-reduce:transition-none",
            nameHidden ? "ms-0 max-w-0 opacity-0 [transition-duration:150ms,300ms,300ms]" : "ms-2 max-w-[200px] opacity-100 [transition-delay:120ms,0ms,0ms] [transition-duration:150ms,300ms,300ms]")}>{name}</span>}
        </>) : (
          <span
            ref={triggerRef}
            className={cn(
              "relative flex size-10 items-center justify-center rounded-full border border-hairline bg-card transition-colors",
              open ? "bg-raised" : "hover:bg-raised/50",
            )}
          >
            <ProfileFace face={face} initials={initials} size={26} />
            {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute end-1 top-1 size-2.5 rounded-full ring-2 ring-app", DOT_COLOR[dot])} />}
          </span>
        )}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <AnimatePresence>{phoneAppOpen && <PhoneAppDialog
        key="phone"
        onClose={() => setPhoneAppOpen(false)}
      />}</AnimatePresence>
    </>
  );
}
