import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import {
  Archive,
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
} from "../icons";

import { Icon, type IconName } from "./Icon";
import { exportUsageLog, trailAvailable } from "@/lib/trail";
import { devToolsShown } from "@/lib/bots-elsewhere";
import { openStartFresh } from "./bot-panel/StartFresh";
import { GROK_FOCUS } from "./SidebarSimpleTop";
import { InitialsAvatar } from "./Avatar";
import { UserFace } from "./UserAvatar";
import { AboutDialog } from "./AboutDialog";
import { PhoneAppDialog } from "./lazy-screens";
import { CloudTile } from "./cloud-buy/parts";
import type { WorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { useAutomationNeedingYou, type AutomationNeedingYou } from "./SidebarFooterNav";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { ShortcutHint } from "./ShortcutHint";
import { useSidebarPhoneStatus } from "./SidebarPhoneButton";
import { api, useStore } from "@/state/store";
import { serverCheckPhase, serverUpdateRow, type ServerUpdateCheck, type ServerUpdatePhase } from "@/lib/server-update";
import type { SyncedAccountFace } from "../../shared/user-avatar";
import { cloudColor } from "@/lib/cloud-look";
import { cn } from "@/lib/cn";
import { shownShare, useUsageDisplay, type UsageDisplay } from "@/lib/usage-display";
import { activeLocale, t } from "@/lib/i18n";
import { appVersion, openExternalLink } from "@/lib/app-links";
import { useOtherServerName } from "@/lib/other-server";
import { showsOtherServer } from "./AppVersionRow";
import type { AppUpdateBridge } from "../../electron/app-update.mjs";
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

/** What `UserFace` draws for a person: an id to seed the drawn head, and the photo and choice that may stand in for it. */
export type PersonFace = { id: string; avatarUrl?: string; avatar?: string };

/** The person's face: this place's saved account face or photo, or a head drawn from their address or name. Nobody to
 * draw for a profile with neither. */
export function personFace(profile: { name?: string; email?: string; avatarUrl?: string; accountFace?: SyncedAccountFace | null } | undefined): PersonFace | null {
  const saved = profile?.accountFace;
  const own = profile?.email?.trim().toLowerCase();
  if (saved && (saved.avatar || !profile?.avatarUrl) && (!own || !saved.email || own === saved.email.trim().toLowerCase())) {
    const photo = saved.avatarUrl || profile?.avatarUrl;
    return { id: saved.id, ...(photo ? { avatarUrl: photo } : {}), ...(saved.avatar ? { avatar: saved.avatar } : {}) };
  }
  const seed = own || profile?.name?.trim();
  return seed ? { id: seed, ...(profile?.avatarUrl ? { avatarUrl: profile.avatarUrl, avatar: "photo" } : {}) } : null;
}

/** The person's face in the sidebar: their photo or drawn head; initials only for a computer's name, an icon for nobody. */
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

/** This computer's account name for a profile with neither a name nor an email: its full name, else its login. */
export function useComputerName(enabled: boolean): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const bridge = window.duskDesktop?.desktopProfile;
    if (!enabled || !bridge) return;
    let active = true;
    void (async () => {
      const full = (await bridge.systemName().catch(() => null))?.trim();
      const login = full ? null : (await bridge.loginName?.().catch(() => null))?.trim();
      if (active) setName(full || login || null);
    })();
    return () => { active = false; };
  }, [enabled]);
  // once the profile has a name or an address, the computer's name stops standing in for it
  return enabled ? name : null;
}

export function profileLabel(profile?: { name?: string; email?: string }): string {
  return profile?.name?.trim() || profile?.email?.trim() || t("sidebar.profile.you");
}

type UpdatePhase = ServerUpdatePhase;

function updateBusy(phase: UpdatePhase, pending = false): boolean {
  return pending || phase === "checking";
}

function UpdateIcon({ phase, pending, size = 18 }: { phase: UpdatePhase; pending: boolean; size?: number }) {
  if (updateBusy(phase, pending)) return <Loader2 size={size} className="animate-spin" />;
  if (phase === "up-to-date") return <Check size={size} />;
  return <RefreshCw size={size} />;
}

export function updateNoteworthy(phase: UpdatePhase, pending = false): boolean {
  return pending || (phase !== "idle" && phase !== "up-to-date" && phase !== "checking");
}

interface UpdateEntry {
  item: SidebarMenuItem;
  phase: UpdatePhase;
  pending: boolean;
  label: string;
  source?: "server";
  check?: ServerUpdateCheck | null;
  toggleAutomatic?: () => void;
}

/** The update a Simple account menu raises to its top row: one waiting to be installed, or one that failed. */
export function simpleUpdateTop(entry: Pick<UpdateEntry, "phase" | "source" | "check"> | null): { label: string; action: string } | null {
  const ready = () => t("sidebar.update.readyShort");
  if (entry?.source === "server") {
    if (entry.phase === "available") return { label: ready(), action: t(entry.check?.install === "docker" && !entry.check.compose?.supported ? "settings.simple.updates.seeRelease" : "sidebar.update.installAction") };
    if (entry.phase === "reload") return { label: ready(), action: t("sidebar.update.restartAction") };
  }
  return null;
}

/**
 * this app's own updater when it installs its own updates and the page is this computer's own: the server's check would
 * point at the download page, ignoring the staged rollout that updater follows
 */
async function ownAppUpdater(): Promise<AppUpdateBridge | null> {
  const bridge = window.duskDesktop?.appUpdate;
  if (!bridge?.download || showsOtherServer()) return null;
  const state = await bridge.state().catch(() => null);
  return state?.mode === "self" ? bridge : null;
}

export function useServerUpdateItem(enabled: boolean): UpdateEntry | null {
  const [phase, setPhase] = useState<ServerUpdatePhase>("idle");
  const [check, setCheck] = useState<ServerUpdateCheck | null>(null);
  const otherServer = useOtherServerName(enabled);

  const [error, setError] = useState("");
  const updating = check?.compose?.phase === "updating";
  useEffect(() => {
    if (phase !== "up-to-date" || check?.compose) return;
    const timer = setTimeout(() => setPhase("idle"), 3000);
    return () => clearTimeout(timer);
  }, [phase, check]);

  useEffect(() => {
    if (!updating || !check) return;
    const target = check;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 25 * 60_000;
    let disconnected = 0;
    async function refresh() {
      try {
        const status = await api<Pick<ServerUpdateCheck, "current" | "compose">>("/api/updates/compose", { timeoutMs: 15_000 });
        if (!active) return;
        if (!status.current || !status.compose || (!status.compose.supported && status.compose.phase !== "failed")) throw new Error("Reconnecting");
        disconnected = 0;
        if (status.compose.phase !== "updating") {
          const next = { ...target, ...status, available: target.latest !== status.current && target.available };
          setCheck(next);
          setPhase(serverCheckPhase(next));
          return;
        }
      } catch {
        if (!active) return;
        disconnected ||= Date.now();
      }
      if (Date.now() >= deadline || (disconnected && Date.now() - disconnected > 120_000)) {
        setError(t("settings.updates.hostUnreachable"));
        setPhase("error");
        setCheck(null);
        return;
      }
      timer = setTimeout(() => void refresh(), 4000);
    }
    timer = setTimeout(() => void refresh(), 4000);
    return () => { active = false; clearTimeout(timer); };
  }, [updating, check]);

  if (!enabled) return null;
  const fail = (cause: unknown) => {
    setError(friendlyError(cause));
    setPhase("error");
  };
  const mutate = async (path: string, body: object) => {
    if (!check) return;
    setPhase("checking");
    setError("");
    try {
      const compose = await api<NonNullable<ServerUpdateCheck["compose"]>>(path, { method: "POST", body: JSON.stringify(body), timeoutMs: 30_000 });
      setCheck({ ...check, compose });
      setPhase(serverCheckPhase(check));
    } catch (cause) { fail(cause); }
  };
  const row = serverUpdateRow(phase, check, appVersion(), otherServer);
  const supported = check?.compose?.supported;
  const install = phase === "available" && supported;
  const label = updating ? t("settings.updates.updatingServer") : install
    ? t("settings.updates.installServer", { name: otherServer ?? t("settings.updates.thisServer"), version: check!.latest! }) : row.label;
  return {
    phase, check, pending: updating, label, source: "server",
    toggleAutomatic: supported ? () => void mutate("/api/updates/automatic", { enabled: !check.compose?.automatic }) : undefined,
    item: {
      key: "update", label,
      subtitle: error || [check?.compose?.message, supported ? undefined : row.subtitle].filter(Boolean).join(" ") || undefined,
      icon: <UpdateIcon phase={phase} pending={updating} />,
      disabled: phase === "checking" || updating,
      keepOpen: true,
      attention: phase === "available" || phase === "reload" || phase === "error",
      attentionTone: phase === "error" || check?.compose?.phase === "failed" ? "danger" : "accent",
      onSelect: () => {
        if (install) return void mutate("/api/updates/apply", {});
        if (phase === "available" && check?.releaseUrl) return void openExternalLink(check.releaseUrl);
        if (phase === "reload") return window.location.reload();
        setPhase("checking");
        setError("");
        void ownAppUpdater().then(async (own) => {
          if (own) {
            await own.download?.();
            const state = await own.state();
            setCheck(null);
            setPhase(state.ready || state.available || state.manual ? "idle" : "up-to-date");
            return;
          }
          const next = await api<ServerUpdateCheck>("/api/updates/check", { timeoutMs: 20_000 });
          setCheck(next);
          setPhase(serverCheckPhase(next));
        }).catch(fail);
      },
    },
  };
}

function useConnectPhoneEntry(cloudHome: boolean): ConnectPhoneEntry | null {
  const target = currentPhonePairingTarget(cloudHome);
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
  }, [offered, target]);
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
    subtitle: entry.team ? t("sidebar.menu.connectPhone.team", { team: entry.team }) : t(entry.subtitleKey),
    icon: <Smartphone size={18} />,
    trailing: entry.target === "computer" && connected ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" /> : undefined,
    onSelect: onConnect,
  } satisfies SidebarMenuItem];
}

export function toolMenuItems({ archived }: { archived?: ArchivedBots }): SidebarMenuItem[] {
  return archived?.count ? [{ key: "archived", label: t("sidebar.archived.title"), icon: <Archive size={16} />, value: String(archived.count), onSelect: archived.open }] : [];
}

/** The account button's name: the person, then whatever its dot is raised for. */
export function accountLabel(name: string, { automationsNeedYou, update }: { automationsNeedYou: boolean; update: string | null }): string {
  return [name, automationsNeedYou ? t("sidebar.account.automationsNeedYou") : "", update ?? ""].filter(Boolean).join(" · ");
}

export type AccountDot = "danger" | "accent";
const DOT_COLOR: Record<AccountDot, string> = { danger: "bg-danger", accent: "bg-accent" };

/** The avatar's dot: red while automations or a failed update need the person, the accent for an update. */
export function accountDot({ automationsNeedYou, update }: { automationsNeedYou: boolean; update: "failed" | "news" | null }): AccountDot | null {
  if (automationsNeedYou || update === "failed") return "danger";
  return update ? "accent" : null;
}

export function placeMenuItems(place: Pick<WorkspacePlace, "current" | "cloudHome" | "openMenu" | "switchable">): SidebarMenuItem[] {
  if (!place.switchable) return [];
  const here = <Check size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" />;
  const current = place.current;
  const icon = cloudColor(current?.color) ? <CloudTile color={current?.color} size={16} />
    : current?.local === false || (place.cloudHome && !current) ? <Cloud size={16} /> : <Laptop size={16} />;
  return current ? [{ key: "place", label: current.name, icon, trailing: here, onSelect: place.openMenu }] : [];
}

export function simplePhoneItems({ connected, onGetApp }: { connected: boolean; onGetApp: () => void }): SidebarMenuItem[] {
  return [{
    key: "phone-app",
    label: t("sidebar.menu.connectPhone"),
    icon: <Smartphone size={18} />,
    trailing: connected ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" /> : undefined,
    onSelect: onGetApp,
  }];
}

type PlanWindowUse = { available: boolean; usedPercent: number | null; resetsAt: string | null };
export type PlanUsageWindows = { providers: Array<{ ok: boolean; plan: string | null; weekly: PlanWindowUse; fiveHour: PlanWindowUse; extra?: Array<{ label: string; usedPercent: number }> }> };

export interface UsageSummary {
  value: string;
  weekly?: boolean;
  resets?: string;
}

export function resetsIn(at: number | null, now: number): string | undefined {
  if (at === null || !Number.isFinite(at) || at <= now) return undefined;
  const hours = (at - now) / 3_600_000;
  const format = new Intl.RelativeTimeFormat(activeLocale(), { numeric: "auto" });
  return t("sidebar.menu.resets", { when: hours < 24 ? format.format(Math.max(1, Math.round(hours)), "hour") : format.format(Math.round(hours / 24), "day") });
}

const usageValue = (usedPercent: number, display: UsageDisplay) =>
  t(display === "left" ? "sidebar.menu.usageLeft" : "sidebar.menu.usageUsed", { percent: shownShare(usedPercent, display) });

export function planUsageSummary(report: PlanUsageWindows | null, now = Date.now(), display: UsageDisplay = "used"): UsageSummary | null {
  const signedIn = report?.providers.filter((provider) => provider.ok) ?? [];
  for (const window of ["weekly", "fiveHour"] as const) {
    const known = signedIn.map((provider) => provider[window]).filter((entry) => entry.available && entry.usedPercent !== null);
    if (known.length === 0) continue;
    const tightest = known.reduce((most, entry) => (entry.usedPercent! > most.usedPercent! ? entry : most));
    const resets = resetsIn(tightest.resetsAt ? Date.parse(tightest.resetsAt) : null, now);
    return { value: usageValue(tightest.usedPercent!, display), weekly: window === "weekly", ...(resets ? { resets } : {}) };
  }
  const budgets = signedIn.flatMap((provider) => provider.extra?.filter((extra) => extra.label === "Monthly spend" || extra.label === "Monthly") ?? []);
  return budgets.length ? { value: usageValue(Math.max(...budgets.map((budget) => budget.usedPercent)), display) } : null;
}

function usePlanUsageSummary(enabled: boolean, display: UsageDisplay): UsageSummary | null {
  const [report, setReport] = useState<PlanUsageWindows | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void api<PlanUsageWindows>("/api/plan-usage", { background: true })
      .then((next) => { if (alive) setReport(next); })
      .catch(() => {});
    return () => { alive = false; };
  }, [enabled]);
  return planUsageSummary(report, Date.now(), display);
}

export function profileMenuItems({
  phone,
  usage,
  usageSummary = null,
  update,
  updateTop = null,
  simple,
  onUsage,
  onSettings,
  onShortcuts,
  onAbout,
}: {
  phone: SidebarMenuItem[];
  usage: boolean;
  usageSummary?: UsageSummary | null;
  update: SidebarMenuItem | null;
  updateTop?: { label: string; action: string } | null;
  simple?: { tools: SidebarMenuItem[]; places: SidebarMenuItem[] };
  onUsage: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
}): SidebarMenuItem[] {
  const local: SidebarMenuItem[] = [
    ...(trailAvailable() ? [{ key: "usage-log", label: t("sidebar.menu.exportUsageLog"), icon: <FileText size={18} />, onSelect: () => void exportUsageLog("menu").catch(() => {}) } satisfies SidebarMenuItem] : []),
    {
      key: "shortcuts",
      label: t("sidebar.menu.shortcuts"),
      icon: <Keyboard size={18} />,
      ...(simple ? {} : { trailing: <ShortcutHint id="shortcuts-cheat-sheet" /> }),
      onSelect: onShortcuts,
    },
    { key: "about", label: t("sidebar.menu.about"), icon: <Info size={18} />, onSelect: onAbout },
    ...devItems(<Icon name="code" size={18} />),
  ];
  const usageItem: SidebarMenuItem | null = usage ? {
    key: "usage",
    label: usageSummary?.weekly ? t("sidebar.menu.weeklyUsage") : t("settings.section.usage"),
    ...(usageSummary ? { value: usageSummary.value } : {}),
    ...(usageSummary?.resets ? { subtitle: usageSummary.resets } : {}),
    ...(simple ? { chevron: true } : {}),
    icon: <Gauge size={18} />,
    onSelect: onUsage,
  } : null;
  const settings: SidebarMenuItem = { key: "settings", label: t("sidebar.menu.settings"), icon: <SettingsIcon size={18} />, onSelect: onSettings };
  const present = (...items: Array<SidebarMenuItem | null | false>) => items.filter((item): item is SidebarMenuItem => Boolean(item));
  if (!simple) return [...present(usageItem), ...phone, ...local, settings, ...present(update)];
  const raised: SidebarMenuItem | null = update && updateTop ? {
    ...update,
    label: updateTop.label,
    subtitle: undefined,
    attention: false,
    trailing: <span className="flex h-6 shrink-0 items-center rounded-full bg-ink px-2.5 text-[12px] font-medium text-app">{updateTop.action}</span>,
  } : null;
  const groups = [
    present(raised),
    [...present(usageItem), ...phone, ...local, settings, ...(raised ? [] : present(update))],
    simple.tools,
    simple.places,
  ].filter((group) => group.length > 0);
  return groups.flatMap((group, at) => group.map((item, index) => (at > 0 && index === 0 ? { ...item, separatorBefore: true } : item)));
}

/** Dev builds only (devToolsShown): a row that deletes everything for a fresh install (the Start fresh reset). */
function devItems(icon: ReactNode): SidebarMenuItem[] {
  return devToolsShown() ? [{ key: "dev-fresh-install", label: t("startFresh.devMenu"), icon, separatorBefore: true, onSelect: openStartFresh }] : [];
}

/** Grok's profile menu: the phone app, shortcuts, the usage log, about and Settings. Everything else is in Settings. */
export function grokProfileMenuItems({ onGetApp, onShortcuts, onAbout, onSettings, onNeedsYou }: {
  /** the avatar's red dot for an automation that needs the person: a first row that opens it in its bot's panel */
  onNeedsYou?: () => void;
  /** absent while the phone app is hidden (phoneAppEnabled) */
  onGetApp?: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  onSettings: () => void;
}): SidebarMenuItem[] {
  const icon = (name: IconName) => <Icon name={name} size={14} />;
  const menu: SidebarMenuItem[] = [
    ...(onGetApp ? [{ key: "mobile", label: t("sidebar.menu.connectPhone"), icon: icon("device-mobile"), onSelect: onGetApp } satisfies SidebarMenuItem] : []),
    { key: "shortcuts", label: t("sidebar.menu.shortcuts"), icon: icon("keyboard"), onSelect: onShortcuts },
    ...(trailAvailable() ? [{ key: "usage-log", label: t("sidebar.menu.exportUsageLog"), icon: icon("file-list"), onSelect: () => void exportUsageLog("menu").catch(() => {}) } satisfies SidebarMenuItem] : []),
    { key: "about", label: t("sidebar.menu.about"), icon: icon("info"), onSelect: onAbout },
    ...devItems(icon("code")),
    { key: "settings", label: t("sidebar.menu.settings"), icon: icon("gear"), onSelect: onSettings },
  ];
  const needsYou: SidebarMenuItem[] = onNeedsYou ? [{ key: "needs-you", label: t("sidebar.account.automationsNeedYou"), icon: icon("alarm-clock"), attention: true, attentionTone: "danger", onSelect: onNeedsYou }] : [];
  return [needsYou, menu]
    .filter((group) => group.length > 0)
    .flatMap((group, at) => group.map((item, index) => (at > 0 && index === 0 ? { ...item, separatorBefore: true } : item)));
}

export interface ArchivedBots {
  count: number;
  open: () => void;
}

export interface SimpleAccount {
  place: WorkspacePlace;
  owner: string | null;
  automationsNeedYou: boolean;
  /** the automation the dot is raised for, which the menu's first row opens */
  needsYou?: AutomationNeedingYou | null;
  archived?: ArchivedBots;
}

export function useSimpleAccount(place: WorkspacePlace, owner: string | null, archived?: ArchivedBots): SimpleAccount {
  const needsYou = useAutomationNeedingYou();
  return { place, owner, automationsNeedYou: needsYou !== null, needsYou, archived };
}

/** `circle` is the phone's round avatar button at the top of the bot list. */
export function SidebarProfileMenu({ iconOnly = false, rail = false, circle = false, simple: account, named = false, nameHidden = false }: {
  /** `named`: Simple's avatar with the person's name beside it, when the footer has the room. */
  iconOnly?: boolean; rail?: boolean; circle?: boolean; simple?: SimpleAccount; named?: boolean;
  /** grok folds the name away while the Connect apps pill widens beside it */
  nameHidden?: boolean;
} = {}) {
  const { state, dispatch } = useStore();
  const simple = account !== undefined;
  const [menuOpen, setMenuOpen] = useState(false);
  const usageDisplay = useUsageDisplay();
  const engineUsage = usePlanUsageSummary(simple && menuOpen && window.duskDesktop?.remoteClient?.active !== true, usageDisplay);
  const phone = useSidebarPhoneStatus();
  const connectPhone = useConnectPhoneEntry(state.config?.cloudHome === true);
  const update = useServerUpdateItem(true);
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
  // grok's footer falls back to the computer's account: its initial in the grey circle, its name beside it
  const computer = useComputerName(simple && !profile?.name?.trim() && !profile?.email?.trim());
  const name = computer ?? profileLabel(profile);
  const remote = window.duskDesktop?.remoteClient?.active === true;
  const phoneApp = phoneAppEnabled();

  // a team's place pairs from Settings, where its policy is said; anywhere else the dialog shows the code at once
  const getApp = () => {
    if (connectPhone && !connectPhone.team) setPhoneAppOpen(true);
    else dispatch(phonePairingSettingsAction());
  };
  const grokItems = simple ? grokProfileMenuItems({
    onGetApp: phoneApp ? getApp : undefined,
    onShortcuts: () => {
      triggerRef.current?.closest("button")?.focus();
      dispatch({ type: "toggleShortcuts", open: true });
    },
    onAbout: () => setAboutOpen(true),
    onSettings: () => dispatch({ type: "toggleAppSettings", open: true, section: "general" }),
    onNeedsYou: account?.needsYou ? () => {
      const { id, botId } = account.needsYou!;
      dispatch({ type: "openRoutine", routineId: id, botId });
    } : undefined,
  }) : null;
  const items = grokItems ?? profileMenuItems({
    phone: !phoneApp ? []
      : simple
      ? simplePhoneItems({ connected: phone.kind === "connected", onGetApp: getApp })
      : phoneMenuItems({
        entry: connectPhone,
        connected: phone.kind === "connected",
        onConnect: getApp,
      }),
    usage: !remote,
    usageSummary: engineUsage,
    update: update?.item ?? null,
    updateTop: simple ? simpleUpdateTop(update) : null,
    ...(account ? { simple: {
      tools: toolMenuItems({ archived: account.archived }),
      places: placeMenuItems(account.place),
    } } : {}),
    onUsage: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }),
    onSettings: () => dispatch({ type: "toggleAppSettings" }),
    onShortcuts: () => {
      triggerRef.current?.closest("button")?.focus();
      dispatch({ type: "toggleShortcuts", open: true });
    },
    onAbout: () => setAboutOpen(true),
  });
  const noteworthy = update && updateNoteworthy(update.phase, update.pending);
  const needsYou = account?.automationsNeedYou === true;
  const initials = computer ? computer[0]!.toUpperCase() : profileInitials(profile);
  const nameless = simple && initials === "?" ? <UserRound size={18} strokeWidth={1.75} aria-hidden /> : undefined;
  const label = accountLabel(name, { automationsNeedYou: needsYou, update: simple && noteworthy && update ? update.label : null });
  const dot = accountDot({ automationsNeedYou: needsYou, update: noteworthy ? (update.phase === "error" ? "failed" : "news") : null });

  return (
    <>
      <SidebarPopoverMenu
        items={items}
        grok={simple}
        ariaLabel={name}
        onOpenChange={simple ? setMenuOpen : undefined}
        triggerClassName={simple && named ? cn("group/account flex max-w-full items-center rounded-full pe-1 text-[13px] leading-[18px] tracking-[0.015em] text-ink transition-[background-color,color,width,padding] duration-300 ease-[cubic-bezier(.2,0,0,1)] hover:text-ink-secondary aria-expanded:text-ink-secondary", nameHidden && "pe-0", GROK_FOCUS) : iconOnly || simple ? cn("group/acct flex shrink-0", circle || simple ? "rounded-full" : "rounded-xl") : "w-full"}
        triggerTitle={iconOnly || (simple && !named) ? label : undefined}
        triggerLabel={label}
        triggerTour={account?.place.switchable ? "server-switcher" : undefined}
        renderTrigger={({ open }) => simple ? (<>
          <span
            ref={triggerRef}
            data-sidebar-account="" data-morph="account"
            className={cn("relative flex size-10 items-center justify-center rounded-full", !named && (open ? "bg-ink/[0.06]" : "hover:bg-ink/[0.06]"))}
          >
            <ProfileFace face={computer ? null : face} initials={initials} size={face && !computer ? 36 : 40} fallback={nameless} fontSize={14} className="bg-composer leading-[14px] tracking-[-0.35px] text-ink-secondary inset-ring inset-ring-ink/[0.08] group-hover/acct:bg-[color-mix(in_srgb,var(--color-ink)_5%,var(--color-composer))] group-aria-expanded/acct:bg-[color-mix(in_srgb,var(--color-ink)_7%,var(--color-composer))]" />
            {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute -right-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-panel", DOT_COLOR[dot])} />}
          </span>
          {named && <span aria-hidden="true" data-sidebar-account-name="" className={cn("min-w-0 truncate text-[14px] font-medium leading-5 tracking-[0.01em] transition-[opacity,margin,max-width] ease-[cubic-bezier(.2,0,0,1)] motion-reduce:transition-none",
            nameHidden ? "ms-0 max-w-0 opacity-0 [transition-duration:150ms,300ms,300ms]" : "ms-2 max-w-[200px] opacity-100 [transition-delay:120ms,0ms,0ms] [transition-duration:150ms,300ms,300ms]")}>{name}</span>}
        </>) : iconOnly ? (
          <span
            ref={triggerRef}
            className={cn(
              "relative flex items-center justify-center rounded-xl transition-colors",
              rail ? "size-10" : "size-[46px]",
              circle && "size-10 rounded-full border border-hairline bg-card",
              open ? "bg-raised" : "hover:bg-raised/50",
            )}
          >
            <ProfileFace face={computer ? null : face} initials={initials} size={rail ? 30 : circle ? 26 : 28} />
            {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute end-1 top-1 size-2.5 rounded-full ring-2 ring-app", DOT_COLOR[dot])} />}
          </span>
        ) : (
          <span
            ref={triggerRef}
            className={cn(
              "flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors",
              open ? "bg-raised" : "hover:bg-raised/50",
            )}
          >
            <ProfileFace face={computer ? null : face} initials={profileInitials(profile)} size={28} />
            <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-ink">{name}</span>
            {noteworthy && (
              <span
                title={update.label}
                aria-label={update.label}
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full",
                  update.phase === "error" ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent",
                )}
              >
                <UpdateIcon phase={update.phase} pending={update.pending} size={14} />
              </span>
            )}
          </span>
        )}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <AnimatePresence>{phoneAppOpen && <PhoneAppDialog
        key="phone"
        open
        onClose={() => setPhoneAppOpen(false)}
        remote={remote}
        cloudHome={state.config?.cloudHome === true}
      />}</AnimatePresence>
    </>
  );
}
