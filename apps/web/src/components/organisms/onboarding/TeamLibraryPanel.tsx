import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { grokImportPreview, grokOpening, teamImportPreview, withRoutineTime, type PendingTeamImport } from "@/lib/team-import";
import { addTemplate } from "@/lib/template-add";
import { isGrokAddress, type GrokMarketplaceErrorCode } from "../../../../../../packages/shared/grok-marketplace";
import type { LocaleKey } from "@/locales";
import { addProjectTeam, loadGithubTemplate, loadGrokTemplate, useMatchingCommunityBots, useScoutedFolder } from "@/state/server-data/team-library";
import { ApiError, useStore } from "@/state/store";
import { ArrowLeft, Compass, ExternalLink, FolderOpen, Link, Search, UploadCloud, X } from "@/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "@/styles/settings.css";

import { TEAM_GLYPHS, TeamImportDetails } from "./TeamImportDetails";
import { GrokImportDetails } from "./GrokImportDetails";
import { TabList, Tabs } from "@/components/atoms/Tabs";
import { Checkbox } from "@/components/atoms/Checkbox";
import { BareField } from "@/components/atoms/BareField";
import { TextField } from "@/components/atoms/TextField";
import { Pressable } from "@/components/atoms/Pressable";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { ReadyBotGallery } from "@/components/organisms/sidebar/ReadyBotGallery";
import { MAX_TEAM_FILE_BYTES } from "../../../../../../packages/shared/package-format";
import { takeImportName } from "../../../../../../packages/shared/import-name";
import { friendlyError } from "@/lib/plain-error";
import { glassPopupTopInset } from "@/lib/glass-popup";
import { markConnectAppsReturn, takeTemplatesHandoff } from "./SidebarTemplates";
import { openConnectApps } from "@/components/organisms/connect-apps/open";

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

const DIRECTORY_COLORS = ["cyan", "red", "purple", "green", "orange"] as const;

const LEAVE_MS = 120;

async function openExternal(url: string): Promise<void> {
  if (window.takoDesktop?.openExternal) {
    await window.takoDesktop.openExternal(url);
    return;
  }
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (opened) opened.opener = null;
}

export function TeamLibraryPanel({
  onClose,
  onImported,
  returnFocusRef,
  initialUrl,
}: {
  onClose: () => void;
  onImported: (result: TeamImportResult) => void;
  returnFocusRef: React.RefObject<HTMLButtonElement | null>;
  initialUrl?: string;
}) {
  const { state, dispatch } = useStore();
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<TeamTab>("explore");
  const [handoff] = useState(takeTemplatesHandoff);
  const [slideIn, setSlideIn] = useState(handoff);
  const [pending, setPending] = useState<PendingTeamImport | null>(null);
  const [retimedRoutines, setRetimedRoutines] = useState<ReadonlySet<string>>(new Set());
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLoading, setLinkLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [scoutFolder, setScoutFolder] = useState("");
  const [scoutedFolder, setScoutedFolder] = useState<string | null>(null);
  const project = useScoutedFolder(scoutedFolder);
  const { value: scouted } = project;
  const communityBots = useMatchingCommunityBots(scouted ? scoutedFolder : null);
  const { value: directory } = communityBots;
  const folderError = error || (project.whyFailed && friendlyError(project.whyFailed));
  const scouting = scoutedFolder !== null && !project.isNewest && !project.failed;
  const [pickedDirectory, setPickedDirectory] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const leaveTimer = useRef<number | null>(null);
  const leave = useCallback(() => {
    if (leaveTimer.current !== null) return;
    setLeaving(true);
    leaveTimer.current = window.setTimeout(() => closeRef.current(), LEAVE_MS);
  }, []);
  useEffect(() => () => { if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current); }, []);

  const currentBotCount = state.bots.filter((bot) => !bot.hidden).length;
  const takenNames = new Set(state.bots.map((bot) => bot.name.trim().toLowerCase()));
  const importedNames = pending?.members.map((member) => takeImportName(member.name, takenNames)) ?? [];

  useEffect(() => {
    dialogRef.current?.focus();
    return () => returnFocusRef.current?.focus();
  }, [returnFocusRef]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !importing) {
        event.preventDefault();
        event.stopPropagation();
        if (pending) setPending(null);
        else leave();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      const items = Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled], [tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (!dialog || items.length === 0) return;
      const first = items[0]!;
      const last = items.at(-1)!;
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [importing, leave, pending]);

  const previewManifest = (preview: PendingTeamImport) => {
    setPending(preview);
    setRetimedRoutines(new Set());
    setError("");
  };

  const readFile = async (file: File) => {
    if (file.size > MAX_TEAM_FILE_BYTES) throw new Error(t("templates.fileTooLarge"));
    const raw = await file.text();
    let manifest: unknown = raw;
    if (!file.name.toLowerCase().endsWith(".md")) {
      try {
        manifest = JSON.parse(raw);
      } catch {
        throw new Error("That team file is not valid JSON.");
      }
    }
    previewManifest(teamImportPreview(manifest));
  };

  const loadLink = async (requestedUrl: string) => {
    if (!requestedUrl.trim()) return;
    setLinkLoading(true);
    setError("");
    try {
      if (isGrokAddress(requestedUrl)) {
        const loaded = await loadGrokTemplate(requestedUrl.trim());
        previewManifest(grokImportPreview(loaded.document, loaded.grok));
        return;
      }
      previewManifest(teamImportPreview(await loadGithubTemplate(requestedUrl.trim())));
    } catch (cause) {
      setError(linkError(cause));
    } finally {
      setLinkLoading(false);
    }
  };

  useEffect(() => {
    if (!initialUrl) return;
    setTab("import");
    setLinkUrl(initialUrl);
    void loadLink(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const scoutTarget = scoutFolder.trim();

  const runScout = (folder: string) => {
    setError("");
    setPickedDirectory(new Set());
    if (folder !== scoutedFolder) return setScoutedFolder(folder);
    void project.askAgain();
    if (scouted) void communityBots.askAgain();
  };

  const pickScoutFolder = async () => {
    const chosen = await window.takoDesktop?.pickFolder?.(scoutTarget || undefined);
    if (!chosen) return;
    setScoutFolder(chosen);
    runScout(chosen);
  };

  const togglePicked = (slug: string) => setPickedDirectory((before) => {
    const next = new Set(before);
    if (!next.delete(slug)) next.add(slug);
    return next;
  });

  const createProject = async () => {
    if (!scouted || scoutedFolder === null || creating) return;
    setCreating(true);
    setError("");
    try {
      // Security: community bots join as ordinary manifest members, so the import boundary (persona only, no grants)
      // applies.
      const extras = (directory ?? [])
        .filter((candidate) => pickedDirectory.has(candidate.slug))
        .map((candidate, index) => ({
          key: `dir-${candidate.slug}`,
          name: candidate.name,
          title: candidate.category || t("templates.communityBot"),
          description: candidate.prompt,
          appearance: { color: DIRECTORY_COLORS[index % DIRECTORY_COLORS.length] },
        }));
      const manifest = {
        ...scouted.suggestion.manifest,
        team: {
          ...scouted.suggestion.manifest.team,
          members: [...scouted.suggestion.manifest.team.members, ...extras],
        },
      };
      const response = await addProjectTeam(scoutedFolder, manifest);
      for (const bot of response.bots) dispatch({ type: "botAdded", bot });
      const first = response.bots[0];
      if (first) dispatch({ type: "select", id: first.id });
      onImported({
        name: scouted.profile.name,
        members: response.bots.length,
      });
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setCreating(false);
    }
  };


  return createPortal(
    <div
      className="ui-dialog-scrim templates-scrim fixed inset-0 z-50 flex items-center justify-center"
      style={{ paddingTop: handoff ? 0 : glassPopupTopInset() }}
      data-leaving={leaving ? "" : undefined}
      data-handoff={handoff ? "" : undefined}
      onMouseDown={(event) => event.target === event.currentTarget && !importing && leave()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-library-title"
        tabIndex={-1}
        className="templates-sheet settings-dialog"
        style={{ height: handoff ? "min(702px, 100vh - 32px)" : "min(700px, 100vh - 32px)" }}
        data-wipe-in={slideIn ? "push" : undefined}
        onAnimationEnd={(event) => { if ((event.target as Element).parentElement === event.currentTarget) setSlideIn(false); }}
      >
        <header className="settings-pane-header" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {handoff && !pending && (
                <IconButton label={t("connectApps.title")}
                  onClick={() => {
                    markConnectAppsReturn();
                    onClose();
                    openConnectApps();
                  }}
                  disabled={importing}
                >
                  <ArrowLeft size={18} />
                </IconButton>
              )}
              {pending && (
                <IconButton label={t("templates.back")}
                  onClick={() => {
                    setPending(null);
                    setError("");
                  }}
                  disabled={importing}
                >
                  <ArrowLeft size={18} />
                </IconButton>
              )}
              <h2 id="team-library-title" className="settings-pane-title truncate">
                {pending ? pending.name : t("templates.title")}
              </h2>
            </div>
            {pending && <p className="m-0 ml-9 mt-1 text-[13px] leading-[18px] tracking-[0.015em] text-ink-secondary">
                {pending.kind === "package"
                    ? pending.library
                      ? t("teamImport.library")
                      : pending.version === 2
                      ? t("teamImport.sharedTeam", { count: pending.members.length })
                      : t("templates.playbookSummary", { count: pending.members.length })
                    : t("templates.readyBots", { count: pending.members.length })}
            </p>}
          </div>
        </header>
        <button type="button" onClick={leave} disabled={importing} aria-label={t("templates.close")} className="settings-close disabled:opacity-50">
          <X size={14} />
        </button>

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
                  onOpen={(url) => void openExternal(url)}
                />
              )}
              {error && <div role="alert" className="mt-4 text-[13px] text-danger">{error}</div>}
            </div>

            <footer className="flex flex-col gap-3 border-t border-transparent px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <div className="text-[13px] text-ink-secondary">
                {t(currentBotCount === 0 ? "templates.existingNone" : currentBotCount === 1 ? "templates.existingOne" : "templates.existingMany", { count: currentBotCount })}
                {" "}{pending.library
                  ? t("teamImport.libraryAdds")
                  : pending.members.length === 0
                  ? ""
                  : t("teamImport.newSection", { name: pending.teamName ?? pending.name })}
              </div>
              <Button look="primary" busy={importing} busyLabel={t("templates.importing")}
                onClick={() => void importTeam()}
              >
                {pending.library ? t("teamImport.addPresets") : t("templates.addTeam")}
              </Button>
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
              {tab === "explore" && (
                <div>
                  <ReadyBotGallery search={search} onAdded={onClose} />
                </div>
              )}

              {tab === "import" && (
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".md,.json,text/markdown,application/json"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (!file) return;
                      void readFile(file).catch((cause) => setError(friendlyError(cause)));
                    }}
                  />
                  <div className="mb-3 text-[12px] font-medium text-ink-secondary">{t("templates.bringYourOwn")}</div>
                  <div className="grid gap-5 md:grid-cols-2">
                    <Pressable
                      onClick={() => fileInputRef.current?.click()}
                      onDragEnter={(event) => {
                        event.preventDefault();
                        setDragging(true);
                      }}
                      onDragOver={(event) => event.preventDefault()}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDragging(false);
                        const file = event.dataTransfer.files[0];
                        if (file) void readFile(file).catch((cause) => setError(friendlyError(cause)));
                      }}
                      className={cn(
                        "flex min-h-56 flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors",
                        dragging ? "border-accent bg-accent/5" : "border-transparent bg-raised/20 hover:bg-raised/35",
                      )}
                    >
                      <UploadCloud size={27} className="text-accent" />
                      <span className="mt-3 text-[14px] font-medium text-ink">{t("templates.chooseFile")}</span>
                      <span className="mt-1 text-[13px] text-ink-secondary">{t("templates.dropFile")}</span>
                    </Pressable>

                    <div className="flex min-h-56 flex-col justify-center px-6">
                      <Link size={25} className="text-ink-secondary" />
                      <h3 className="mt-3 text-[14px] font-medium text-ink">{t("templates.loadLink")}</h3>
                      <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{t("templates.linkHint")}</p>
                      <div className="mt-4 flex gap-2">
                        <TextField value={linkUrl} onValueChange={setLinkUrl} onEnter={() => void loadLink(linkUrl)}
                          placeholder={t("templates.linkPlaceholder")} aria-label={t("templates.linkUrl")} className="min-w-0 flex-1" />
                        <Button look="primary" busy={linkLoading}
                          onClick={() => void loadLink(linkUrl)}
                          disabled={!linkUrl.trim()}
                        >
                          {t("templates.load")}
                        </Button>
                      </div>
                    </div>
                  </div>
                  {error && <div role="alert" className="mt-4 text-[13px] text-danger">{error}</div>}
                </div>
              )}

              {tab === "scout" && (
                <div>
                  <div className="mb-3 text-[12px] font-medium text-ink-secondary">{t("templates.startFolder")}</div>
                  <p className="max-w-2xl text-[13px] leading-relaxed text-ink-secondary">
                    {t("templates.scoutHint")}
                  </p>
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <TextField value={scoutFolder} onValueChange={setScoutFolder} onEnter={() => { if (scoutTarget) runScout(scoutTarget); }}
                      placeholder="/path/to/your/project" aria-label={t("templates.projectFolder")} className="min-w-0 flex-1" />
                    {Boolean(window.takoDesktop?.pickFolder) && (
                      <Button icon={<FolderOpen />}
                        onClick={() => void pickScoutFolder()}
                        disabled={scouting}
                      >
                        {t("templates.browse")}
                      </Button>
                    )}
                    <Button look="primary" icon={<Compass />} busy={scouting} busyLabel={t("templates.scouting")}
                      onClick={() => runScout(scoutTarget)}
                      disabled={!scoutTarget}
                    >
                      {t("templates.scout")}
                    </Button>
                  </div>

                  {scouted && (
                    <div className="mt-6">
                      <div className="rounded-2xl bg-raised/25 px-5 py-4">
                        <div className="text-[15px] font-semibold text-ink">{scouted.profile.name}</div>
                        {scouted.profile.summary && (
                          <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{scouted.profile.summary}</p>
                        )}
                        {scouted.profile.stacks.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {scouted.profile.stacks.map((stack) => (
                              <span key={stack} className="rounded-full bg-raised px-2.5 py-1 text-[12px] text-ink-secondary">
                                {stack}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-5 text-[12px] font-medium text-ink-secondary">{t("templates.suggestedTeam")}</div>
                      <div className="mt-1 grid grid-cols-1 gap-x-10 md:grid-cols-2">
                        {scouted.suggestion.manifest.team.members.map((member, index) => (
                          <div key={member.key} className="flex min-h-[64px] items-center gap-3 border-b border-transparent px-1 py-3">
                            <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg text-[13px] font-semibold", TEAM_GLYPHS[index % TEAM_GLYPHS.length])}>
                              {member.name.slice(0, 1).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-[14px] font-medium text-ink">
                                {member.name} <span className="font-normal text-ink-secondary">· {member.title}</span>
                              </div>
                              <div className="mt-0.5 truncate text-[12px] text-ink-secondary">
                                {scouted.suggestion.reasons[member.key] ?? ""}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {directory && directory.length > 0 && (
                        <>
                          <div className="mt-5 text-[12px] font-medium text-ink-secondary">{t("templates.communityDirectory")}</div>
                          <div className="mt-1 flex flex-col">
                            {directory.map((candidate) => (
                              <div key={candidate.slug} className="flex items-center gap-3 border-b border-transparent px-1">
                                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3">
                                  <Checkbox checked={pickedDirectory.has(candidate.slug)} onCheckedChange={() => togglePicked(candidate.slug)} />
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-[14px] font-medium text-ink">
                                      {candidate.name}
                                      {candidate.category && <span className="font-normal text-ink-secondary"> · {candidate.category}</span>}
                                    </div>
                                    <div className="mt-0.5 truncate text-[12px] text-ink-secondary">
                                      {t("templates.matches", { values: candidate.matched.join(", ") })}
                                    </div>
                                  </div>
                                </label>
                                <IconButton square size="row"
                                  onClick={() => void openExternal(candidate.detailUrl)}
                                  label={t("templates.openDirectory", { name: candidate.name })}
                                  title={t("templates.readBeforeAdding")}
                                >
                                  <ExternalLink size={14} />
                                </IconButton>
                              </div>
                            ))}
                          </div>
                        </>
                      )}

                      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                        <Button look="primary" busy={creating} busyLabel={t("templates.creating")}
                          onClick={() => void createProject()} className="self-start">
                          {t("templates.addTeam")}
                        </Button>
                      </div>
                      <p className="mt-2 text-[12px] text-ink-secondary">
                        {t("templates.addScoutedHint")}
                      </p>
                    </div>
                  )}
                  {folderError && <div role="alert" className="mt-4 text-[13px] text-danger">{folderError}</div>}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
