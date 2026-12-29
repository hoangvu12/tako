import type { Bot, Task } from "@/state/store";
import type { WireProject } from "../../../../packages/shared/projects";
import type { BotConversation } from "./bot-conversations";
import { needsYou, needsYouFirst, workNode, workTree, type WorkNode } from "./started-work";

export interface ProjectGroup {
  project: WireProject;
  threads: WorkNode[];
  current: boolean;
  unread: boolean;
}

export interface GroupedConversations {
  withoutProject: BotConversation[];
  startedUnder: ReadonlyMap<string, WorkNode[]>;
  projects: ProjectGroup[];
}

export const projectOf = (projects: readonly WireProject[], { project: id }: Pick<Task, "project">): WireProject | undefined =>
  id === undefined ? undefined : projects.find((project) => project.id === id || project.formerIds?.includes(id));

const isRunning = (node: WorkNode): boolean => node.state === "working" || node.children.some(isRunning);

export function markOf(threads: readonly WorkNode[]): "needs-you" | "working" | undefined {
  if (threads.some(needsYou)) return "needs-you";
  return threads.some(isRunning) ? "working" : undefined;
}

export function groupByProject(bots: readonly Bot[], bot: Bot, conversations: readonly BotConversation[], projects: readonly WireProject[]): GroupedConversations {
  const threadsOf = new Map<WireProject, Map<string, WorkNode>>();
  const file = (project: WireProject, node: WorkNode) => {
    if (!threadsOf.has(project)) threadsOf.set(project, new Map());
    threadsOf.get(project)!.set(node.id, node);
  };
  const stayingIn = (within: WireProject | undefined, nodes: readonly WorkNode[]): WorkNode[] => nodes.flatMap((node) => {
    const own = projectOf(projects, node) ?? within;
    const placed = { ...node, children: stayingIn(own, node.children) };
    if (!own || own === within) return [placed];
    file(own, placed);
    return [];
  });

  const taskOf = (conversation: BotConversation) => bot.tasks!.find(({ threadId }) => threadId === conversation.threadId)!;
  const projectOfChat = (conversation: BotConversation) => (conversation.main ? undefined : projectOf(projects, taskOf(conversation)));
  const withoutProject: BotConversation[] = [], startedUnder = new Map<string, WorkNode[]>();
  for (const conversation of conversations) {
    const project = projectOfChat(conversation);
    if (project) {
      stayingIn(undefined, [{ ...workNode(bots, { bot, task: taskOf(conversation) }), runningInBranch: true }]);
      continue;
    }
    withoutProject.push(conversation);
    startedUnder.set(conversation.threadId, stayingIn(undefined, workTree(bots, [conversation.threadId])));
  }
  return {
    withoutProject, startedUnder,
    projects: projects.flatMap((project) => {
      const threads = threadsOf.get(project);
      if (!threads) return [];
      const chats = conversations.filter((conversation) => projectOfChat(conversation) === project);
      return [{
        project, threads: needsYouFirst([...threads.values()].sort((a, b) => a.createdAt - b.createdAt)),
        current: chats.some((chat) => chat.current), unread: chats.some((chat) => chat.unread),
      }];
    }),
  };
}
