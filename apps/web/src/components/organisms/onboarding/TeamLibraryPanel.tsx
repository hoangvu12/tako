import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Search } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { grokImportPreview, grokOpening, NotATeamFile, teamImportPreview, withRoutineTime, type PendingTeamImport } from "@/lib/team-import";
import { addTemplate } from "@/lib/template-add";
import type { LocaleKey } from "@/locales";
import { loadGithubTemplate, loadGrokTemplate } from "@/state/server-data/team-library";
import { ApiError, useStore } from "@/state/store";
import { BareField } from "@/components/atoms/BareField";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { TabList, Tabs } from "@/components/atoms/Tabs";
import { Window } from "@/components/molecules/Window";
import { WindowClose } from "@/components/molecules/WindowClose";
import { openConnectApps } from "@/components/organisms/connect-apps/open";
import { ReadyBotGallery } from "@/components/organisms/sidebar/ReadyBotGallery";
import { isGrokAddress, type GrokMarketplaceErrorCode } from "../../../../../../packages/shared/grok-marketplace";
import { takeImportName } from "../../../../../../packages/shared/import-name";
import { MAX_TEAM_FILE_BYTES } from "../../../../../../packages/shared/package-format";
import { FolderTeamTab, useFolderTeam } from "./FolderTeam";
import { GrokImportDetails } from "./GrokImportDetails";
import { markConnectAppsReturn, takeTemplatesHandoff } from "./SidebarTemplates";
import { TeamFileTab } from "./TeamFileTab";
import { TeamImportDetails } from "./TeamImportDetails";
import { Problem } from "@/components/molecules/Problem";
import "@/styles/settings.css";

export interface TeamImportResult {
  name: string;
  members: number;
  presets?: number;
  connections?: number;
}

const GROK_ERRORS: Record<GrokMarketplaceErrorCode, LocaleKey> = {
  bad_link: "grokImport.error.badLink",
  not_listed: "grokImport.error.notListed",
  changed: "grokImport.error.changed",
  too_large: "grokImport.error.tooLarge",
  unavailable: "grokImport.error.unavailable",
};

function linkError(cause: unknown): string {
  const code = cause instanceof ApiError ? cause.body?.code : undefined;
  return typeof code === "string" && Object.hasOwn(GROK_ERRORS, code) ? t(GROK_ERRORS[code as GrokMarketplaceErrorCode]) : friendlyError(cause);
}

const TABS = [["explore", "templates.explore"], ["import", "templates.import"], ["scout", "templates.fromFolder"]] as const;
type TeamTab = (typeof TABS)[number][0];

async function manifestIn(file: File): Promise<unknown> {
  if (file.size > MAX_TEAM_FILE_BYTES) throw new Error(t("templates.fileTooLarge"));
  const raw = await file.text();
  if (file.name.toLowerCase().endsWith(".md")) return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw new NotATeamFile();
  }
}

function aboutPending({ kind, library, version, members }: PendingTeamImport): string {
  const count = members.length;
  if (kind !== "package") return t("templates.readyBots", { count });
  if (library) return t("teamImport.library");
  return t(version === 2 ? "teamImport.sharedTeam" : "templates.playbookSummary", { count });
}

function whatIsAdded({ library, members, teamName, name }: PendingTeamImport): string {
  if (library) return t("teamImport.libraryAdds");
  return members.length === 0 ? "" : t("teamImport.newSection", { name: teamName ?? name });
}

const ErrorLine = ({ children }: { children: string }) => <Problem at="inline" className="mt-4">{children}</Problem>;

export function TeamLibraryPanel({ onClose, onImported, initialUrl }: {
  onClose: () => void;
  onImported: (result: TeamImportResult) => void;
  initialUrl?: string;
}) {
  const { state, dispatch } = useStore();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<TeamTab>("explore");
  const [handoff] = useState(takeTemplatesHandoff);
  const [slideIn, setSlideIn] = useState(handoff);
  const [pending, setPending] = useState<PendingTeamImport | null>(null);
  const [retimedRoutines, setRetimedRoutines] = useState<ReadonlySet<string>>(new Set());
  const [link, setLink] = useState("");
  const [linkLoading, setLinkLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [handsBack, setHandsBack] = useState(false);
  const folderTeam = useFolderTeam({ onImported, onError: setError });

  const currentBotCount = state.bots.filter((bot) => !bot.hidden).length;
  const takenNames = new Set(state.bots.map((bot) => bot.name.trim().toLowerCase()));
  const importedNames = pending?.members.map((member) => takeImportName(member.name, takenNames)) ?? [];

  const preview = (found: PendingTeamImport) => {
    setPending(found);
    setRetimedRoutines(new Set());
    setError("");
  };

  const readFile = (file: File) => void manifestIn(file).then((manifest) => preview(teamImportPreview(manifest))).catch((cause) => setError(cause instanceof NotATeamFile ? t("templates.notATeamFile") : friendlyError(cause)));

  const loadLink = async (wanted: string) => {
    const url = wanted.trim();
    if (!url) return;
    setLinkLoading(true);
    setError("");
    try {
      if (isGrokAddress(url)) {
        const loaded = await loadGrokTemplate(url);
        preview(grokImportPreview(loaded.document, loaded.grok));
      } else preview(teamImportPreview(await loadGithubTemplate(url)));
    } catch (cause) {
      setError(linkError(cause));
    } finally {
      setLinkLoading(false);
    }
  };

  useEffect(() => {
    if (!initialUrl) return;
    setTab("import");
    setLink(initialUrl);
    void loadLink(initialUrl);
  }, [initialUrl]);

  const importTeam = async () => {
    if (!pending) return;
    setImporting(true);
    setError("");
    try {
      const response = await addTemplate(pending.manifest, dispatch, grokOpening(pending));
      onImported({
        name: pending.name,
        members: response.bots.length,
        ...(response.connections?.length ? { connections: response.connections.length } : {}),
        ...(response.presets?.length ? { presets: response.presets.length } : {}),
      });
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setImporting(false);
    }
  };

  const backToApps = () => {
    setHandsBack(true);
    markConnectAppsReturn();
    onClose();
    openConnectApps();
  };

  return (
    <Window
      ref={dialogRef}
      size="page"
      aria-labelledby="team-library-title"
      initialFocus={() => dialogRef.current}
      dismissible={!importing}
      onClose={onClose}
      onEscape={() => { if (pending) setPending(null); else onClose(); }}
      entrance={!handoff}
      exit={!handsBack}
      data-settings-look="simple"
      data-wipe-in={slideIn ? "push" : undefined}
      onAnimationEnd={(event) => { if ((event.target as Element).parentElement === event.currentTarget) setSlideIn(false); }}
      className="settings-window settings-look templates-sheet"
    >
      <header className="settings-pane-header" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {(pending || handoff) && (
              <IconButton label={t(pending ? "templates.back" : "connectApps.title")} onClick={() => { if (pending) { setPending(null); setError(""); } else backToApps(); }} disabled={importing}>
                <ArrowLeft size={18} />
              </IconButton>
            )}
            <h2 id="team-library-title" className="settings-pane-title truncate">{pending ? pending.name : t("templates.title")}</h2>
          </div>
          {pending && <p className="m-0 ml-9 mt-1 text-label text-ink-secondary">{aboutPending(pending)}</p>}
        </div>
      </header>
      <WindowClose label={t("templates.close")} onClick={onClose} disabled={importing} className="settings-close" />

      {pending ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-6 sm:px-8">
            <TeamImportDetails pending={pending} importedNames={importedNames} />
            {pending.grok && (
              <GrokImportDetails
                pending={pending}
                grok={pending.grok}
                retimed={retimedRoutines}
                onTime={(key, time) => {
                  setPending(withRoutineTime(pending, key, time));
                  setRetimedRoutines(new Set([...retimedRoutines, key]));
                }}
                onOpen={(url) => void openExternalLink(url)}
              />
            )}
            {error && <ErrorLine>{error}</ErrorLine>}
          </div>
          <footer className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div className="text-label text-ink-secondary">
              {t(currentBotCount === 0 ? "templates.existingNone" : currentBotCount === 1 ? "templates.existingOne" : "templates.existingMany", { count: currentBotCount })} {whatIsAdded(pending)}
            </div>
            <Button look="primary" busy={importing} busyLabel={t("templates.importing")} onClick={() => void importTeam()}>{t(pending.library ? "teamImport.addPresets" : "templates.addTeam")}</Button>
          </footer>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-3 px-6 pb-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
            <Tabs value={tab} onValueChange={(next) => { setTab(next); setError(""); }}>
              <TabList label={t("templates.source")} tabs={TABS.map(([value, label]) => ({ value, label: t(label) }))} />
            </Tabs>
            {tab === "explore" && (
              <label className="flex h-8 w-full items-center gap-1.5 px-[11px] sm:w-[280px]">
                <Search size={14} aria-hidden="true" className="shrink-0 text-ink/56" />
                <BareField value={search} onValueChange={setSearch} placeholder={t("templates.search")} aria-label={t("templates.search")} className="min-w-0 flex-1 text-label" />
              </label>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-3">
            {tab === "explore" && <ReadyBotGallery search={search} onAdded={onClose} />}
            {tab === "import" && <TeamFileTab link={link} onLink={setLink} loading={linkLoading} onLoad={() => void loadLink(link)} onFile={readFile} />}
            {tab === "scout" && <FolderTeamTab team={folderTeam} onOpen={(url) => void openExternalLink(url)} />}
            {tab !== "explore" && (error || (tab === "scout" && folderTeam.problem)) && <ErrorLine>{error || folderTeam.problem || ""}</ErrorLine>}
          </div>
        </>
      )}
    </Window>
  );
}
