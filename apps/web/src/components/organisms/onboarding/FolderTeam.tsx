import { useState } from "react";
import { Compass, ExternalLink, FolderOpen } from "@/icons";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { addProjectTeam, useMatchingCommunityBots, useScoutedFolder } from "@/state/server-data/team-library";
import { useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { Checkbox } from "@/components/atoms/Checkbox";
import { IconButton } from "@/components/atoms/IconButton";
import { TextField } from "@/components/atoms/TextField";
import { MemberLetter, PartTitle } from "./import-parts";
import type { TeamImportResult } from "./TeamLibraryPanel";

const COMMUNITY_BOT_COLORS = ["cyan", "red", "purple", "green", "orange"] as const;

export function useFolderTeam({ onImported, onError }: { onImported: (result: TeamImportResult) => void; onError: (error: string) => void }) {
  const { dispatch } = useStore();
  const [typedFolder, setTypedFolder] = useState("");
  const [scoutedFolder, setScoutedFolder] = useState<string | null>(null);
  const project = useScoutedFolder(scoutedFolder);
  const { value: scouted } = project;
  const communityBots = useMatchingCommunityBots(scouted ? scoutedFolder : null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const folder = typedFolder.trim();

  const scout = (wanted = folder) => {
    if (!wanted) return;
    onError("");
    setPicked(new Set());
    if (wanted !== scoutedFolder) return setScoutedFolder(wanted);
    void project.askAgain();
    if (scouted) void communityBots.askAgain();
  };

  const browse = async () => {
    const chosen = await window.takoDesktop?.pickFolder?.(folder || undefined);
    if (!chosen) return;
    setTypedFolder(chosen);
    scout(chosen);
  };

  const togglePicked = (slug: string) => setPicked((before) => {
    const next = new Set(before);
    if (!next.delete(slug)) next.add(slug);
    return next;
  });

  const create = async () => {
    if (!scouted || scoutedFolder === null || creating) return;
    setCreating(true);
    onError("");
    try {
      // Security: community bots join as ordinary manifest members, so the import boundary (persona only, no grants)
      // applies.
      const extras = (communityBots.value ?? [])
        .filter((candidate) => picked.has(candidate.slug))
        .map((candidate, index) => ({
          key: `dir-${candidate.slug}`,
          name: candidate.name,
          title: candidate.category || t("templates.communityBot"),
          description: candidate.prompt,
          appearance: { color: COMMUNITY_BOT_COLORS[index % COMMUNITY_BOT_COLORS.length] },
        }));
      const { manifest } = scouted.suggestion;
      const response = await addProjectTeam(scoutedFolder, { ...manifest, team: { ...manifest.team, members: [...manifest.team.members, ...extras] } });
      for (const bot of response.bots) dispatch({ type: "botAdded", bot });
      const first = response.bots[0];
      if (first) dispatch({ type: "select", id: first.id });
      onImported({ name: scouted.profile.name, members: response.bots.length });
    } catch (cause) {
      onError(friendlyError(cause));
    } finally {
      setCreating(false);
    }
  };

  return {
    typedFolder, setTypedFolder, canScout: folder !== "", scout, browse, scouted, communityBots: communityBots.value ?? [], picked, togglePicked, create, creating,
    scouting: scoutedFolder !== null && !project.isNewest && !project.failed,
    problem: project.whyFailed && friendlyError(project.whyFailed),
  };
}
type FolderTeam = ReturnType<typeof useFolderTeam>;

export function FolderTeamTab({ team, onOpen }: { team: FolderTeam; onOpen: (url: string) => void }) {
  return (
    <>
      <PartTitle className="mb-3">{t("templates.startFolder")}</PartTitle>
      <p className="max-w-2xl text-label leading-relaxed text-ink-secondary">{t("templates.scoutHint")}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <TextField value={team.typedFolder} onValueChange={team.setTypedFolder} onEnter={() => team.scout()}
          placeholder="/path/to/your/project" aria-label={t("templates.projectFolder")} className="min-w-0 sm:flex-1" />
        {Boolean(window.takoDesktop?.pickFolder) && <Button icon={<FolderOpen />} onClick={() => void team.browse()} disabled={team.scouting}>{t("templates.browse")}</Button>}
        <Button look="primary" icon={<Compass />} busy={team.scouting} busyLabel={t("templates.scouting")} onClick={() => team.scout()} disabled={!team.canScout}>{t("templates.scout")}</Button>
      </div>
      {team.scouted && <ScoutedTeam team={team} scouted={team.scouted} onOpen={onOpen} />}
    </>
  );
}

function ScoutedTeam({ team, scouted, onOpen }: { team: FolderTeam; scouted: NonNullable<FolderTeam["scouted"]>; onOpen: (url: string) => void }) {
  const { profile, suggestion } = scouted;
  return (
    <div className="mt-6">
      <div className="rounded-2xl bg-raised/25 px-5 py-4">
        <div className="text-lead font-semibold text-ink">{profile.name}</div>
        {profile.summary && <p className="mt-1 text-label leading-relaxed text-ink-secondary">{profile.summary}</p>}
        {profile.stacks.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {profile.stacks.map((stack) => <span key={stack} className="rounded-full bg-raised px-2.5 py-1 text-small text-ink-secondary">{stack}</span>)}
          </div>
        )}
      </div>

      <PartTitle className="mt-5">{t("templates.suggestedTeam")}</PartTitle>
      <div className="mt-1 grid grid-cols-1 gap-x-10 md:grid-cols-2">
        {suggestion.manifest.team.members.map((member, index) => (
          <div key={member.key} className="flex min-h-[64px] items-center gap-3 px-1 py-3">
            <MemberLetter name={member.name} index={index} />
            <BotLines name={member.name} about={member.title} line={suggestion.reasons[member.key] ?? ""} />
          </div>
        ))}
      </div>

      {team.communityBots.length > 0 && (
        <>
          <PartTitle className="mt-5">{t("templates.communityDirectory")}</PartTitle>
          <div className="mt-1 flex flex-col">
            {team.communityBots.map((candidate) => (
              <div key={candidate.slug} className="flex items-center gap-3 px-1">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3">
                  <Checkbox checked={team.picked.has(candidate.slug)} onCheckedChange={() => team.togglePicked(candidate.slug)} />
                  <BotLines name={candidate.name} about={candidate.category} line={t("templates.matches", { values: candidate.matched.join(", ") })} />
                </label>
                <IconButton square size="row" onClick={() => onOpen(candidate.detailUrl)} label={t("templates.openDirectory", { name: candidate.name })} title={t("templates.readBeforeAdding")}>
                  <ExternalLink size={14} />
                </IconButton>
              </div>
            ))}
          </div>
        </>
      )}

      <Button look="primary" busy={team.creating} busyLabel={t("templates.creating")} onClick={() => void team.create()} className="mt-6">{t("templates.addTeam")}</Button>
      <p className="mt-2 text-small text-ink-secondary">{t("templates.addScoutedHint")}</p>
    </div>
  );
}

function BotLines({ name, about, line }: { name: string; about?: string; line: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="truncate text-body font-medium text-ink">{name}{about && <span className="font-normal text-ink-secondary"> · {about}</span>}</div>
      <div className="mt-0.5 truncate text-small text-ink-secondary">{line}</div>
    </div>
  );
}
