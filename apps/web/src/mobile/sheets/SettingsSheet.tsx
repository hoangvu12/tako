import { useState, useRef, useEffect, useCallback, useMemo, useSyncExternalStore } from "react";
import { Folder, UserRound, ChevronRight, Plus, Bell, Palette, Hand, Mic, ZoomIn, Globe, ShieldCheck, CalendarClock, Plug, KeyRound, SlidersHorizontal, RefreshCw, Sparkles } from "../../icons";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Pressable } from "@/components/atoms/Pressable";
import { useYou } from "@/components/organisms/sidebar/use-you";
import { UserFace } from "@/components/atoms/UserAvatar";
import { t } from "@/lib/i18n";
import { useVoiceServiceTarget, consumeVoiceServiceTarget } from "@/lib/open-settings";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { type SkinChoice, subscribeSkin, readSkinChoice, THEME_SKINS, applySkinChoice } from "@/lib/skins";
import { localeChoices } from "@/locales";
import { useStore } from "@/state/store";
import { useConnections } from "../connection/connections";
import { type Place, usePlaces, type PlacesState } from "../connection/places";
import { useHapticsEnabled, haptic, setHapticsEnabled } from "../haptics";
import { subscribeTextSize, readTextSize } from "../text-scale";
import { SubPageContext, type SubPage } from "@/components/molecules/sub-page";
import { VoiceInputSettings } from "@/components/organisms/voice/VoiceInputSettings";
import { servicePage } from "@/components/organisms/voice/choose/VoicePages";
import { usePlatform } from "../platform";
import { whenMayLeave } from "@/lib/leave-guard";
import { useUnsavedPresetOpen } from "@/components/organisms/voice/presets/draft";
import { closesOnBack } from "../back-layers";
import { Sheet } from "../Sheet";
import { SheetStack } from "../sheet/sheet-props";
import { StackPage } from "../sheet/StackPage";
import { NavStack } from "../NavStack";
import { AboutYouPage } from "./AboutYouPage";
import { NotificationsSheet } from "./NotificationsSheet";
import { NotificationSettings } from "./NotificationSettings";
import { RoutinesSheet } from "./RoutinesSheet";
import { openConnectApps } from "@/components/organisms/connect-apps/open";
import { VaultSheet } from "./VaultSheet";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { NamePage } from "./NamePage";
import { UpdatesPage, WhatsNewPage } from "./UpdatesPage";
import { AdvancedPage } from "./AdvancedPage";
import { PermissionsPage } from "./PermissionsPage";
import { ProjectsPage } from "./ProjectsPage";
import type { SheetPageProps } from "./registry";
import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import { LanguagePage } from "./LanguagePage";
import { PlacesList } from "./PlacesList";
import { TextSizePage } from "./TextSizePage";
import { KeptChoices, KeptValuesUnread } from "@/components/organisms/settings/KeptRows";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { NavRow, rowArrowCls, rowCls, UnderRow } from "@/components/molecules/Row";
import { Card, PanelSections } from "@/components/molecules/RowGroup";
import { cn } from "@/lib/cn";

export type PhoneIdentity = { kind: "computer"; name: string } | { kind: "none" };

export function phoneIdentity(connections: readonly MobileConnectionRecord[], activeId: string | null): PhoneIdentity {
  const shownFirst = [...connections].sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId));
  if (shownFirst[0]) return { kind: "computer", name: shownFirst[0].label };
  return { kind: "none" };
}

export function readableWorkspace(label: string | null | undefined): string | null {
  const value = label?.trim();
  if (!value) return null;
  if (/:\/\//.test(value) || /^\[?[0-9a-f:.]+\]?(:\d+)?$/i.test(value) || /^[\w.-]+:\d+$/.test(value) || /^localhost$/i.test(value)) return null;
  return value;
}

export function settingsIdentity(input: { name?: string | null; identity: PhoneIdentity }): { title: string; subtitle: string } {
  const { identity } = input;
  const title = input.name?.trim() || t("mobile.settings.you");
  const subtitle = (identity.kind === "computer" ? t("mobile.settings.connectedTo", { name: readableWorkspace(identity.name) ?? t("mobile.connection.yourComputer") }) : "")
    || t("mobile.settings.onComputer");
  return { title, subtitle };
}

const SETTINGS_PAGES = ["aboutYou", "language", "textSize", "voice", "notifications", "routines", "permissions", "projects", "vault", "updates", "whatsNew", "advanced"] as const;

type SettingsPage =
  | (typeof SETTINGS_PAGES)[number]
  | { kind: "renamePlace"; place: Place };

export function removePlaceCopy(place: Pick<Place, "name">): { heading: string; body: string } {
  const name = place.name.trim() || t("mobile.connection.yourComputer");
  return { heading: t("mobile.settings.removeComputerTitle", { name }), body: t("mobile.settings.removeComputerBody", { name }) };
}

const linkedPage = (page: string | undefined): SettingsPage | null => SETTINGS_PAGES.find((one) => one === page) ?? null;

export const SettingsSheet = ({ sheet, open, onClose, onOpenSheet, onOpenChat }: SheetPageProps<"settings">) => {
  const { state } = useStore();
  const placesState = usePlaces(state.connected === true);
  const [page, setPage] = useState<SettingsPage | null>(() => linkedPage(sheet.page));
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) setPage(linkedPage(sheet.page));
    wasOpen.current = open;
  }, [open, sheet.page]);
  const [pageHolds, setPageHolds] = useState(false);
  const pop = useCallback(() => setPage(null), []);
  const stack = useMemo(() => ({ back: pop }), [pop]);
  const stepsBackOnBack = page !== null;
  useEffect(() => {
    if (stepsBackOnBack) return closesOnBack(pop);
  }, [stepsBackOnBack, pop]);
  const pageProps = { open: true, onClose: pop, onOpenSheet, onOpenChat };
  const shown = page === "aboutYou" ? <AboutYouPage onClose={pop} onHold={setPageHolds} />
    : page === "notifications" ? <NotificationsSheet sheet={{ kind: "notifications" }} {...pageProps} />
    : page === "routines" ? <RoutinesSheet sheet={{ kind: "routines" }} {...pageProps} />
    : page === "vault" ? <VaultSheet sheet={{ kind: "vault" }} {...pageProps} />
    : page === "language" ? <LanguagePage />
    : page === "textSize" ? <TextSizePage />
    : page && typeof page === "object" ? <NamePage key={page.place.id} title={t("mobile.settings.renamePlace")} label={t("mobile.settings.placeName")} placeholder={t("mobile.settings.placeNamePlaceholder")}
      value={page.place.name} maxLength={60} action={t("mobile.settings.save")} errorMessage={t("mobile.settings.renamePlaceError", { name: page.place.name })}
      onSave={async (name) => { const ok = await placesState.rename(page.place, name); if (ok) pop(); return ok ? "saved" : "failed"; }} onCancel={pop} />
    : page === "updates" ? <UpdatesPage onClose={pop} />
    : page === "advanced" ? <AdvancedPage onClose={pop} />
    : page === "permissions" ? <PermissionsPage onClose={pop} />
    : page === "projects" ? <ProjectsPage onClose={pop} />
    : page === "whatsNew" ? <WhatsNewPage onClose={pop} />
    : page === "voice" ? <VoicePage onClose={pop} onHold={setPageHolds} />
    : null;
  const pageKey = typeof page === "string" ? page : page ? `${page.kind}:${page.place.id}` : null;
  const base = <StackPage open title={t("mobile.settings.title")} onClose={onClose}><SettingsList onClose={onClose} push={setPage} placesState={placesState} /></StackPage>;
  return (
    <Sheet open={open} onClose={onClose} full flush label={t("mobile.settings.title")} bodyClassName="overflow-hidden pt-0! pb-0">
      <NavStack
        snappy
        base={base}
        page={shown && <SheetStack value={stack}>{shown}</SheetStack>}
        pageKey={pageKey}
        onBack={pop}
        ignoresBackGesture={pageHolds}
      />
    </Sheet>
  );
};

function SettingsList({ onClose, push, placesState }: { onClose: () => void; push: (page: SettingsPage) => void; placesState: PlacesState }) {
  const { state } = useStore();
  const { connections, activeId } = useConnections();
  const you = useYou();
  const platform = usePlatform();
  const hapticsEnabled = useHapticsEnabled();
  const textSize = useSyncExternalStore(subscribeTextSize, readTextSize, () => "system" as const);
  const skin = useSyncExternalStore<SkinChoice>(subscribeSkin, readSkinChoice, () => "system");
  const language = effectiveLanguage(useLanguageChoice(), state.config?.language);
  usePageLanguage(language);
  const { places, expected, open: openPlace, remove } = placesState;
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Place | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const removeCopy = removePlaceCopy(leaving ?? { name: "" });
  const face = you?.face ?? null;
  const identity = settingsIdentity({ name: state.config?.profile?.name, identity: phoneIdentity(connections, activeId) });
  const unread = state.notifications.filter((entry) => !entry.read).length;

  const choosePlace = async (place: Place) => {
    if (opening || place.active) return;
    haptic("pick");
    setOpening(place.id);
    setError(null);
    try {
      await openPlace(place);
    } catch {
      haptic("error");
      setError(t("mobile.settings.workspaceError"));
    } finally {
      setOpening(null);
    }
  };

  const removePlace = async (place: Place) => {
    setIsRemoving(true);
    setError(null);
    try {
      if (await remove(place)) window.location.reload();
    } catch {
      haptic("error");
      setError(t("mobile.settings.removePlaceError", { name: place.name }));
    }
    setIsRemoving(false);
    setLeaving(null);
  };

  return (
    <PanelSections className="gap-7 px-4 pb-6">
      <Card>
        <Pressable look="row" onClick={() => push("aboutYou")} className={cn(rowCls, "py-3.5")}>
          <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-ink/[0.07] text-[20px] font-semibold text-ink">
            {face ? <UserFace account={face} size={56} className="size-full" /> : you?.initials ?? <UserRound aria-hidden size={24} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[19px] font-semibold leading-6 tracking-[-0.01em] text-ink">{identity.title}</span>
            <span data-settings-identity className="block truncate text-body text-ink-secondary">{identity.subtitle}</span>
          </span>
          <ChevronRight aria-hidden size={14} className={rowArrowCls} />
        </Pressable>
      </Card>

      <Card label={t("mobile.settings.workspaces")} error={error}>
        {(places === null || places.length > 0) && (
          <PlacesList
            places={places}
            expected={expected}
            opening={opening}
            disabled={opening !== null || isRemoving}
            onChoose={(place) => { void choosePlace(place); }}
            onRename={(place) => push({ kind: "renamePlace", place })}
            onRemove={setLeaving}
          />
        )}
        <NavRow icon={Plus} title={t("mobile.settings.addPlace")} onClick={() => { haptic("pick"); onClose(); window.dispatchEvent(new Event("tako:add-place")); }} />
      </Card>

      <Card label={t("mobile.settings.notifications")}>
        <NavRow icon={Bell} title={t("mobile.notifications.title")} value={unread || undefined} onClick={() => push("notifications")} />
        <NotificationSettings />
      </Card>

      <Card label={t("mobile.settings.phone")}>
        <div className={cn(rowCls, "gap-3 py-2")}>
          <Palette aria-hidden className="size-5 shrink-0 text-ink-secondary" />
          <SegmentedControl<SkinChoice> label={t("mobile.settings.appearance")} width="equal" className="flex-1" value={skin}
            options={[{ value: "system", label: t("mobile.settings.system") }, { value: THEME_SKINS.light, label: t("mobile.settings.light") }, { value: THEME_SKINS.dark, label: t("mobile.settings.dark") }]}
            onValueChange={(choice) => { haptic("segment"); applySkinChoice(choice); }} />
        </div>
        <SwitchRow wholeRow icon={Hand} title={t("mobile.settings.haptics")} checked={hapticsEnabled} onChange={(enabled) => { setHapticsEnabled(enabled); haptic("toggle"); }} />
        <NavRow icon={Mic} title={t("settings.voice.title")} onClick={() => push("voice")} />
        <NavRow icon={ZoomIn} title={t("mobile.settings.textSize")} value={t(`mobile.settings.textSize.${textSize}`)} onClick={() => push("textSize")} />
        <NavRow icon={Globe} title={t("mobile.settings.language")} value={localeChoices.find((choice) => choice.code === language)?.label ?? t("mobile.settings.system")} onClick={() => push("language")} />
      </Card>

      <Card label={t("mobile.settings.bots")}>
        <NavRow icon={ShieldCheck} title={t("settings.pane.permissions")} onClick={() => push("permissions")} />
        <NavRow icon={CalendarClock} title={t("mobile.settings.routines")} onClick={() => push("routines")} />
        <NavRow icon={Plug} title={t("mobile.settings.connectors")} onClick={() => openConnectApps()} />
        <NavRow icon={KeyRound} title={t("mobile.settings.vault")} onClick={() => push("vault")} />
        <NavRow icon={Folder} title={t("settings.pane.projects")} onClick={() => push("projects")} />
        <NavRow icon={SlidersHorizontal} title={t("settings.pane.advanced")} onClick={() => push("advanced")} />
      </Card>

      <Card label={t("mobile.settings.about")}>
        <NavRow icon={RefreshCw} title={t("settings.simple.page.updates")} onClick={() => push("updates")} />
        <NavRow icon={Sparkles} title={t("whatsNew.title")} onClick={() => push("whatsNew")} />
      </Card>
      <p className="mx-auto -mt-1 px-4 py-3 text-center text-label text-ink-tertiary">
        {t("mobile.settings.version", { version: platform.appVersion })}
      </p>
      <ConfirmDialog open={leaving !== null} title={removeCopy.heading} body={removeCopy.body} confirmLabel={t("mobile.settings.removeComputerAction")} pending={isRemoving}
        onConfirm={() => { if (leaving) void removePlace(leaving); }} onCancel={() => setLeaving(null)} />
    </PanelSections>
  );
}

function VoicePage({ onClose, onHold }: { onClose: () => void; onHold: (holds: boolean) => void }) {
  const service = useVoiceServiceTarget();
  const [pages, setPages] = useState<SubPage[]>(() => (service ? [servicePage(service)] : []));
  useEffect(() => {
    if (!service) return;
    whenMayLeave(() => setPages([servicePage(service)]));
    consumeVoiceServiceTarget();
  }, [service]);
  const holds = useUnsavedPresetOpen();
  useEffect(() => {
    if (!holds) return;
    onHold(true);
    return () => onHold(false);
  }, [holds, onHold]);
  const back = useCallback(() => whenMayLeave(() => setPages((opened) => opened.slice(0, -1))), []);
  const onSubPage = pages.length > 0;
  useEffect(() => (onSubPage ? closesOnBack(back) : undefined), [onSubPage, back]);
  const nav = { at: pages.at(-1)?.id, stack: pages, back, open: (id: string, title: string, inPlaceOfThisPage = false) => whenMayLeave(() => setPages([...pages.slice(0, inPlaceOfThisPage ? -1 : undefined).filter((page) => page.id !== id), { id, title }])) };
  return (
    <Sheet open onClose={() => whenMayLeave(onClose)} back={onSubPage ? back : undefined} title={pages.at(-1)?.title ?? t("settings.voice.title")}>
      <div data-settings-look="simple" data-phone-voice-page="" data-no-swipe={holds ? "" : undefined} className="px-4 pt-2">
        <UnderRow.Provider value={KeptChoices}><SubPageContext.Provider value={nav}><PanelSections className="gap-6"><VoiceInputSettings />{!onSubPage && <KeptValuesUnread />}</PanelSections></SubPageContext.Provider></UnderRow.Provider>
      </div>
    </Sheet>
  );
}
