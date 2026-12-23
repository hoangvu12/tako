export const MEMORY_UPDATE_DEFINITION = {
  name: "memory_update",
  description:
    "Save or remove one fact in your long-term memory library. write: one self-contained statement, saved at once; the same words already saved are kept once. forget: removes the one saved fact with exactly these words, found with recall_memory; for a change, write the new fact, keeping the old value and when it ended, with replaces: both happen in one step. type world: a person, place or organization in the person's life, meta.kind and the full meta.name, which the fact names too. user_profile: the person themselves, shared with all their assistants; you can forget only your own lines, and replace any line when the person tells you it changed. behavior: their standing rule or correction for how you work. workstream: a named effort with an end, meta.name. Contact details go in the Vault (vault_contact), never here.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: { type: "string", enum: ["write", "forget"] },
      type: { type: "string", enum: ["world", "user_profile", "behavior", "workstream"] },
      fact: { type: "string", minLength: 1, maxLength: 1000, description: "One self-contained statement; for forget, the saved text exactly." },
      replaces: { type: "string", minLength: 1, maxLength: 1000, description: "write: the exact saved text of the line this one takes the place of, in the same type and meta." },
      meta: {
        type: "object",
        additionalProperties: false,
        description: "world: kind and name; workstream: name. Needed for forget too.",
        properties: {
          kind: { type: "string", enum: ["person", "place", "organization"] },
          name: { type: "string", minLength: 1, maxLength: 120, description: "The full name." },
        },
      },
    },
    required: ["action", "type", "fact"],
  },
};

export const MEMORY_READ_DEFINITIONS = [
  {
    name: "recall_memory",
    description:
      "Read your memory library: query finds saved facts sharing distinctive words with it (in the fact, its file's name or path), or a literal match when no word does; path instead opens one whole file, like /bot/person/sally-kim. within narrows a query to a type (world, user_profile, behavior, workstream, profile, journal) or a folder or file, like /bot/person. Results give each fact's date, type, path and, for the shared profile, which assistant saved it. Use it before asking the person something again; it does not search conversations (session_search does).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", minLength: 1, description: "A few distinctive words. Leave it out when giving path." },
        path: { type: "string", minLength: 1, description: "One file's exact path, instead of query: every fact in it." },
        within: { type: "string", minLength: 1, description: "With query: a type, or a folder or file path." },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "With query: at most this many facts; default 20." },
      },
    },
  },
  {
    name: "vault_contact",
    description:
      "The person's address book in Vault → Contacts. save: add or update one contact's details the person gave you in their own words (name, relation, emails, phones, addresses); details given merge into that contact. lookup: one field (email, phone or address) of one contact, by name or relation, for a task the person asked for now; say what for in purpose. Never paste the details into memory.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["save", "lookup"] },
        name: { type: "string", minLength: 1, maxLength: 120, description: "Their name, or for lookup how they relate to the person (\"sister\")." },
        relation: { type: "string", maxLength: 120, description: "save: how they relate to the person." },
        emails: { type: "array", maxItems: 10, items: { type: "string", minLength: 1, maxLength: 500 } },
        phones: { type: "array", maxItems: 10, items: { type: "string", minLength: 1, maxLength: 500 } },
        addresses: { type: "array", maxItems: 10, items: { type: "string", minLength: 1, maxLength: 500 } },
        field: { type: "string", enum: ["email", "phone", "address"], description: "lookup: the one field you need." },
        purpose: { type: "string", minLength: 1, maxLength: 200, description: "lookup: the task it is for." },
      },
      required: ["action", "name"],
    },
  },
];
