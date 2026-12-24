import { newId, type ModelSelection } from "./contracts.ts";
import { botBodyId } from "../../packages/shared/bot-body.ts";
import { takoBodyId, takoLookId } from "../../packages/shared/tako-looks.ts";
import { chiefTaken } from "../../packages/shared/bot-owner.ts";
import { takeImportName } from "../../packages/shared/import-name.ts";
import { parseTeamBackup, type BackupTask, type TeamBackup } from "../../packages/shared/team-backup.ts";
import type { BotVisibility } from "../../packages/shared/wire.ts";
import type { BotRecord, Message, Store, TaskRecord } from "./store.ts";
import type { Routine, RoutineManager } from "./routines.ts";
import { adoptLibrary } from "./cloud-send-memory.ts";
import { localDay } from "./local-time.ts";
import { botScope } from "./memory-library.ts";
import { importMemoryText } from "./memory-library-import.ts";

function restoreMemory(botId: string, memory: NonNullable<TeamBackup["bots"][number]["memory"]>): void {
  const today = localDay(Date.now());
  if (memory.file) importMemoryText(botId, "MEMORY.md", memory.file, today);
  for (const topic of memory.topics) importMemoryText(botId, `memory/${topic.name}`, topic.text, today);
  for (const log of memory.logs) importMemoryText(botId, `memory/log/${log.name}`, log.text, today);
  adoptLibrary(botScope(botId), memory.library ?? []);
}

/** Always additive: rollback owns only the fresh records and cannot touch an existing bot or chat. */
export function importTeamBackup(store: Store, routines: RoutineManager, input: unknown, selection: ModelSelection, options: { visibility?: BotVisibility } = {}) {
  const backup = parseTeamBackup(input);
  const bots: BotRecord[] = [];
  const createdRoutines: Routine[] = [];
  const existingBotIds = new Set(store.bots.map((bot) => bot.id));
  const botIds = new Map<string, string>();
  const takenNames = new Set(store.bots.map((bot) => bot.name.trim().toLowerCase()));
  const takenSections = new Set([
    ...store.sections.map((section) => section.toLowerCase()),
    ...store.bots.map((record) => record.section?.trim().toLowerCase() ?? ""),
  ]);
  const sections = new Map<string, string>();
  const sectionFor = (section?: string) => {
    const key = section?.trim() ?? "";
    if (!sections.has(key)) sections.set(key, takeImportName(section?.trim() || "Imported bots", takenSections, 60));
    return sections.get(key)!;
  };
  const restore = (task: BackupTask, threadId: string) => {
    const ids = new Map(task.messages.map((message) => [message.id, newId()]));
    const messages: Message[] = task.messages.map((message) => ({
      id: ids.get(message.id)!, kind: "text", role: message.role, text: message.text, at: message.at,
      parentId: message.parentId ? ids.get(message.parentId)! : null,
      replyToId: message.replyToId ? ids.get(message.replyToId) : undefined,
      // A removed sender keeps its name in the text, never a link to an unrelated local bot with a colliding key.
      ...(message.from && botIds.has(message.from.botId)
        ? { from: { ...message.from, botId: botIds.get(message.from.botId)! } }
        : message.from ? { text: `${message.from.name}:\n${message.text}` } : {}),
      ...(message.serverCard && message.role === "bot" ? { serverCard: true as const } : {}),
      ...(message.via ? { via: message.via } : {}), ...(message.relayed ? { relayed: true } : {}), ...(message.writer ? { sender: { name: message.writer } } : {}),
    }));
    store.importTranscript(threadId, messages, task.activeLeafId ? ids.get(task.activeLeafId)! : null);
  };
  try {
    // Allocate all bot IDs before remapping any conversation participants.
    for (const source of backup.bots) {
      const bot = store.createBot({
        name: takeImportName(source.name, takenNames), title: source.title, description: source.description, soul: source.soul,
        color: source.color, mascotExpression: source.mascotExpression,
        mascotBody: botBodyId(source.mascotBody), ...(source.look ? { look: takoLookId(source.look) } : {}),
        ...(source.takoBody ? { takoBody: takoBodyId(source.takoBody) } : {}),
        mascotFaceColor: source.mascotFaceColor,
        modelSelection: selection, section: sectionFor(source.section),
        // who may see the imported team is the importing admin's choice
        ...(options.visibility ? { visibility: options.visibility } : {}),
      }, { seedMessages: false });
      bots.push(bot);
      botIds.set(source.key, bot.id);
      store.patchBot(bot.id, { composio: false, computer: "off", browser: false, autoApprove: false,
        // a Chief comes in as Chief only where its scope has none yet, so the import never demotes one already here
        connectorTools: {}, toolScope: source.toolScope, hidden: source.hidden, chiefOfStaff: source.chiefOfStaff && !chiefTaken(store.bots, bot), playbooks: source.playbooks,
        ...(source.helperModel === false ? { helperModel: false } : {}) });
      if (source.memory) restoreMemory(bot.id, source.memory);
    }
    for (const source of backup.bots) {
      const bot = store.bot(botIds.get(source.key)!)!;
      const tasks = source.tasks.map((task, i): TaskRecord => {
        const record: TaskRecord = {
          threadId: i === 0 ? bot.threadId : newId(), title: task.title, createdAt: task.createdAt, resumeCursors: {},
          activity: "idle" as const, busy: false, unread: false,
          ...(task.titleFromFirstMessage ? { titleFromFirstMessage: true } : {}), ...(task.outside ? { outside: true } : {}),
          ...(task.botApi ? { botApi: true } : {}), ...(task.chatGroup ? { chatGroup: task.chatGroup } : {}),
        };
        const opener = task.openedBy && botIds.get(task.openedBy.botId);
        if (task.openedBy && opener) record.openedBy = { botId: opener, name: task.openedBy.name, at: task.openedBy.at, ...(task.openedBy.kind ? { kind: task.openedBy.kind } : {}) };
        const closer = task.closedBy && botIds.get(task.closedBy.botId);
        if (task.closedBy && closer) record.closedBy = { botId: closer, name: task.closedBy.name, at: task.closedBy.at };
        if (task.pinned === true) record.pinned = true;
        const newest = task.messages.reduce((max, message) => Math.max(max, message.at), task.createdAt);
        record.updatedAt = newest;
        return record;
      });
      // Own the task IDs before writing transcripts, so rollback also removes partial history.
      store.patchBot(bot.id, { tasks, threadId: tasks[source.tasks.findIndex((task) => task.key === source.activeTask)].threadId });
      source.tasks.forEach((task, i) => restore(task, tasks[i].threadId));
    }
    for (const source of backup.routines) {
      createdRoutines.push(routines.create({ ...source, botId: botIds.get(source.botId)!, enabled: false }));
    }
    return { name: backup.name, bots, routines: createdRoutines };
  } catch (error) {
    for (const routine of createdRoutines) routines.remove(routine.id);
    // createBot can throw after persisting, so every fresh ID is swept.
    for (const bot of store.bots) if (!existingBotIds.has(bot.id)) store.deleteBot(bot.id);
    for (const section of sections.values()) {
      if (store.sections.includes(section)) store.changeEmptySection(section, null);
    }
    throw error;
  }
}
