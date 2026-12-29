import { useState } from "react";

import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { NotRefreshed, UntilLoaded } from "@/components/molecules/LoadFailed";
import { PageIntro } from "@/components/molecules/PageHead";
import { SelectRow } from "@/components/molecules/ControlRows";
import { ColRow, HintOrError, ItemRow, NavRow, RowText } from "@/components/molecules/Row";
import { SavedField } from "@/components/molecules/SavedFields";
import { Card } from "@/components/molecules/RowGroup";
import { useSubPage, type SubPageNav } from "@/components/molecules/sub-page";
import { WindowPresence } from "@/components/molecules/Window";
import { ClearingRulesRows } from "@/components/organisms/computers/WorktreeSettings";
import { AdminOnly } from "@/components/organisms/settings/AdminOnly";
import { Folder, Plus } from "@/icons";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { briefPath } from "@/lib/brief-path";
import { useDevices } from "@/state/server-data/devices";
import { useProjectRename, useProjects, useProjectSaves } from "@/state/server-data/projects";
import { PROJECT_NAME_MAX, type WireProject } from "../../../../../../packages/shared/projects";
import { NO_CLEARING, SETUP_COMMAND_MAX } from "../../../../../../packages/shared/worktree-clearing";
import { FolderPages } from "./FolderPages";
import { addPage, levelOnPage, levelPage, projectOnPage, projectPage } from "./add-levels";

export function AddProjectButton({ open }: Pick<SubPageNav, "open">) {
  const page = addPage();
  return <Button size="row" look="primary" data-projects-add="" onClick={() => open(page.id, page.title)}>{t("projects.add")}</Button>;
}

export function ProjectsPane({ addRow = false }: { addRow?: boolean }) {
  const { at, stack = [] } = useSubPage(), saves = useProjectSaves();
  const project = stack.map(({ id }) => projectOnPage(id)).find(Boolean);
  return (
    <AdminOnly>
      {levelOnPage(at) ? <FolderPages choose={project ? (folder) => saves.setFolder(project, folder) : undefined} /> : projectOnPage(at) ? <ProjectPage id={projectOnPage(at)!} /> : <ProjectList addRow={addRow} />}
    </AdminOnly>
  );
}

function ProjectList({ addRow }: { addRow: boolean }) {
  const { open } = useSubPage();
  const listed = useProjects(), devices = useDevices().value?.devices ?? [];
  const names = ({ copies }: WireProject) => devices.filter(({ id }) => copies.some((copy) => copy.deviceId === id)).map(({ name }) => name).join(", ");
  const add = addPage();
  return (
    <>
      <PageIntro>{t("projects.hint")}</PageIntro>
      <Card data-settings-block="projects" action={listed.value && listed.failed && <NotRefreshed of={listed} />}>
        {!listed.value && <UntilLoaded of={listed} lines={2} />}
        {listed.value?.projects.map((project) => (
          <NavRow key={project.id} data-panel-row="project" icon={Folder} title={project.name} value={names(project)} onClick={() => open(projectPage(project.id, project.name).id, project.name)} />
        ))}
        {addRow && <NavRow icon={Plus} title={t("projects.add")} onClick={() => open(add.id, add.title)} />}
      </Card>
    </>
  );
}

function ProjectPage({ id }: { id: string }) {
  const { back, open } = useSubPage();
  const listed = useProjects(), devices = useDevices().value?.devices ?? [], saves = useProjectSaves();
  const [naming, setNaming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const project = listed.value?.projects.find((one) => one.id === id);
  if (!listed.value) return <Card><UntilLoaded of={listed} lines={2} /></Card>;
  if (!project) return null;
  const chooseFolder = (device: { id: string; name: string }) => {
    const page = levelPage({ at: "device", ...device }, true);
    open(page.id, page.title);
  };
  const folders = devices.flatMap(({ id: deviceId, name, online }) => project.copies.filter((copy) => copy.deviceId === deviceId).map(({ path }) => ({ deviceId, name, online, path })));
  return (
    <>
      <Card data-settings-block="project">
        <NavRow data-panel-row="project-name" title={t("projects.name")} value={project.name} onClick={() => setNaming(true)} />
        <SetupCommandRow project={project} />
      </Card>
      {folders.length > 0 && (
        <Card label={t("projects.folder")}>
          {folders.map(({ deviceId, name, online, path }) => (
            <NavRow key={deviceId} data-panel-row="project-folder" title={name} value={briefPath(path)} tooltip={path} disabled={!online} onClick={() => chooseFolder({ id: deviceId, name })} />
          ))}
        </Card>
      )}
      <ProjectWorktrees project={project} />
      <Card>
        <ItemRow title={t("projects.remove")} hint={t("projects.removeHint")} error={problem}>
          <Button size="row" data-project-remove="" busy={saves.busy(id)} onClick={() => { saves.remove(id).then(back, (error) => setProblem(friendlyError(error))); }}>{t("projects.removeButton")}</Button>
        </ItemRow>
      </Card>
      <WindowPresence>{naming && <NameDialog key="name" project={project} onClose={() => setNaming(false)} onRenamed={(name) => open(projectPage(id, name).id, name)} />}</WindowPresence>
    </>
  );
}

function useProjectChange(id: string) {
  const { change } = useProjectSaves();
  const [problem, setProblem] = useState("");
  const save = (next: Parameters<typeof change>[1]) => {
    setProblem("");
    change(id, next).catch((error) => setProblem(friendlyError(error)));
  };
  return { save, problem };
}

function SetupCommandRow({ project: { id, setupCommand = "" } }: { project: WireProject }) {
  const { save, problem } = useProjectChange(id);
  const title = t("settings.project.setupCommand");
  return (
    <ColRow data-panel-row="project-setup">
      <div>
        <RowText title={title} hint={problem ? <HintOrError hint={t("settings.project.setupHint")} error={problem} /> : t("settings.project.setupHint")} />
      </div>
      <SavedField aria-label={title} value={setupCommand} maxLength={SETUP_COMMAND_MAX} spellCheck={false} autoCapitalize="off" autoCorrect="off" onSave={(command) => save({ setupCommand: command || null })} className="w-full font-mono" />
    </ColRow>
  );
}

function ProjectWorktrees({ project: { id, clearing, clearingRules } }: { project: WireProject }) {
  const { save, problem } = useProjectChange(id);
  return (
    <>
      <Card>
        <SelectRow wholeValue data-panel-row="project-clearing" title={t("settings.worktrees.clear")} error={clearing === "own" ? undefined : problem} value={clearing ?? "computer"} onChange={(next) => save({ clearing: next === "computer" ? null : next })}
          options={[{ value: "computer", label: t("settings.project.sameAsComputer") }, { value: "off", label: t("botPanel.sheet.off") }, { value: "own", label: t("settings.project.ownRules") }]} />
      </Card>
      {clearing === "own" && <ClearingRulesRows rules={{ ...NO_CLEARING, ...clearingRules }} error={problem} onChange={(change) => save({ clearingRules: change })} />}
    </>
  );
}

function NameDialog({ project, onClose, onRenamed }: { project: WireProject; onClose(): void; onRenamed(name: string): void }) {
  const rename = useProjectRename();
  const [name, setName] = useState(project.name);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function submit() {
    setSaving(true);
    try {
      await rename(project.id, name.trim());
      onRenamed(name.trim());
      onClose();
    } catch (error) {
      setProblem(friendlyError(error));
      setSaving(false);
    }
  }
  return (
    <FormDialog data-panel-modal="project" title={project.name} busy={saving} canSave={Boolean(name.trim())} error={problem} onSave={submit} onClose={onClose}>
      <FormField label={t("projects.name")}>
        <TextField autoFocus value={name} disabled={saving} maxLength={PROJECT_NAME_MAX} onValueChange={setName} />
      </FormField>
    </FormDialog>
  );
}
