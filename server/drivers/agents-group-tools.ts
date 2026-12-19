export const GROUP_TOOL_DEFINITIONS = [
  {
    name: "list_group_bots",
    description: "The bots in this group room right now, with their ids and roles. Check it before you @mention someone or say who is here.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "read_group_chat",
    description: "Read this group room's conversation further back than you remember, oldest first, as everyone in it saw it. It reads only this room, never anyone's private chats.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        before: { type: "string", description: "A message id from an earlier page: read the messages before it. Omit for the newest." },
        limit: { type: "integer", description: "How many messages, 1 to 100. Default 30." },
      },
    },
  },
];

export const GROUP_ONLY_TOOL_NAMES: ReadonlySet<string> = new Set(GROUP_TOOL_DEFINITIONS.map((tool) => tool.name));
