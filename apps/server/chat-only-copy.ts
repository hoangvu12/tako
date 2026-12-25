// Security: a chat-only session gets no server alias and no command a bot runs, in answers and in live frames alike.

function withoutCommands<T>(task: T): T {
  if (!task || typeof task !== "object" || !("commands" in task)) return task;
  const { commands: _commands, ...rest } = task;
  return rest as T;
}

function withoutAdminOnly<T extends object>(bot: T): T {
  const { vpsAlias: _vpsAlias, ...rest } = bot as T & { vpsAlias?: unknown; tasks?: unknown };
  const tasks = Array.isArray(rest.tasks) ? rest.tasks as unknown[] : [];
  const shown = tasks.map(withoutCommands);
  if (shown.some((task, index) => task !== tasks[index])) return { ...rest, tasks: shown } as T;
  return "vpsAlias" in bot ? rest as T : bot;
}

/** The same object when nothing changes, so the caller reuses the shared frame. */
export function chatOnlyFrame(payload: Record<string, unknown>): Record<string, unknown> {
  const bot = payload.kind === "bot" ? payload.bot : undefined;
  if (!bot || typeof bot !== "object") return payload;
  const shown = withoutAdminOnly(bot);
  return shown === bot ? payload : { ...payload, bot: shown };
}

export function chatOnlyBody(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const narrow = (record: Record<string, unknown>, depth: number): Record<string, unknown> =>
    Object.fromEntries(Object.entries(record).map(([key, child]) => {
      if (key === "bots" && Array.isArray(child)) return [key, child.map((bot) => (bot && typeof bot === "object" ? withoutAdminOnly(bot as object) : bot))];
      if (key === "task") return [key, withoutCommands(child)];
      if (!child || typeof child !== "object" || Array.isArray(child)) return [key, child];
      if (key === "bot") return [key, withoutAdminOnly(child)];
      return [key, depth > 0 && key !== "messages" ? narrow(child as Record<string, unknown>, depth - 1) : child];
    }));
  return narrow(body as Record<string, unknown>, 1);
}
