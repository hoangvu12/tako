# Team files

A team file (`<team>-<version>.dusk.json`) holds a set of bots for someone
else to add in **Templates → Import**. Nothing in Tako writes one any more.

## What a file can hold

- **Bots:** name, title, description, standing instructions, colour, mascot
  and picture (at most 64 KB).
- **Skills:** the `SKILL.md` text only, never scripts or other files, at most
  100 per bot and 128 per file.
- **Playbooks**, the team's **shared instructions**, **routines** and the
  **Chief of Staff**.
- **Connections:** a remote MCP server's address and the names of the values
  it needs, never the values.
- **Starter notes:** each bot's `MEMORY.md` and topic notes.
- **Connector requirements**, as labels only.
- **Preset bots** ([presets.md](presets.md)).

The format has no field for chat history, keys and passwords, model choices,
computers, or who can see each bot.

## Adding a shared team

Import is additive: everything becomes new records in a new team (numbered if
the name is taken). Nothing in the file can change a bot or team
you already have.

- Bots start at the default approval level, **Full access** (Ask on a hosted
  company workspace), with no connected-app access and the installation's
  default model. A suggested approval level in the file is recorded, never
  applied.
- Skills arrive **switched off**; routines arrive **paused**.
- Each connection becomes a new MCP server that is **switched off** with
  empty values, named after the connection (`crm`, or `crm-2` when `crm` is
  already taken, so it can never pick up credentials you already have). Your
  organization's MCP policy still applies; a refused connection is listed and
  the rest of the team is added. Finish connections in **Plugins → MCP
  servers**.
- Starter notes are written once, through the normal memory writer.
- Preset bots in a file appear in **New bot** under **Imported presets**; a
  bot made from one gets the preset's skills switched off
  ([presets.md](presets.md)).
- A preset file (skills and presets, no bots) adds its presets to New bot and
  nothing else. A file with only skills has nothing to add here and is
  refused.

If any step fails, everything the import created is removed again.

## Moving from Grok Bot

**Settings → General → Bring in from other apps** opens the import page, where
Grok Bot has its own row. It needs no sign-in. Grok Bot has no export button, so
each Bot writes down its own setup. Desktop app only, on the computer running
dusk bot.

1. Send each Bot the export request in its chat. The Bot saves
   `grok-bot-export-<name>.json`, or replies with it and the person saves it, in
   Downloads.
2. The row counts the Bots and what they know about the person. Files named
   `grok-bot-export*` in Downloads are read; a split or re-saved export joins
   up. A Bot in Grok Bot's roster with no export yet is named under the row's
   prompt for AIs online.
3. **Bring in** moves every exported Bot at once into a **Grok Bot** sidebar
   section, then the first bot's chat lists what came over and the one next
   step: turn each routine off in Grok Bot, then on here.

Nothing asks about the move on its own: there is no first-run step or once-only
popup for it, so Settings and the command palette's **Import** are the way in.

| In Grok Bot | Here |
| --- | --- |
| Name, title, instructions | A new bot in its own section, through the `openmaus.package` import |
| Skills | That bot's skills, switched on. One the skill scan flags stays off |
| Memories and facts about you | That bot's `MEMORY.md`, repeats dropped |
| Routine on a schedule | A routine named `<Bot>: <routine>`, paused, with its schedule and time zone and the skills it uses named in its prompt |
| Routine on an event (Slack, GitHub, Linear, Sentry, PagerDuty, email, webhook) or with a schedule that can't be read | Not created: its trigger and instruction are saved in that bot's `memory/grok-bot-event-routines.md` |
| App with a remote `https` MCP address | That bot's MCP server, switched off, with values stripped |
| Other apps | Not carried: their logins stay in Grok Bot. The first bot's chat counts every app to connect again |

Chat history, app logins and the model never come over.

The export text is untrusted. A document with credential-looking keys is refused
whole; token-shaped text elsewhere is redacted before anything uses it. An
address carrying a key in its query loses it, and one with a key in its path is
not carried at all. Importing grants nothing else: the package path sets every
privilege-bearing field itself. A server name you already have is skipped, and a
Bot already moved is not added twice. One file or item that can't be read costs
the rest nothing.

The earlier `dusk.grok/1` export still reads.

When Bring in from other apps opens, and on the computer running dusk bot only, the
desktop app reads through `GET /api/setup-import/grok` (its own window only, never
a paired device, a browser, a bot's shell, a Cloud or a hosted server) those
Downloads files and one slice of the Grok Bot app's UI cache in
`<user data>/sand-client-persistence/`: `roster.last-roster`, for the names of the
Bots on this computer. Nothing else in that folder is opened, nor `~/.grokbot`.

A `cursor-session.json` left in the data folder by an older version is deleted at
start.

The mapping lives in `packages/shared/grok-import.ts`, the local look in
`apps/server/grok-local.ts`, the move in `apps/web/src/lib/grok-move.ts` and `apps/web/src/lib/bot-move.ts`, the
row in `apps/web/src/components/ImportSettings.tsx`.

## The file format

`openmaus.package` version 2, defined in `packages/shared/package-format.ts`, the one
module the app, the import preview and Admin all validate with. It still
reads version 1 files (JSON and the BotMRR Markdown playbook). Older apps
refuse version 2 files with their existing "not supported" message; Admin can
produce a version 1 download for them. A file is at most 4 MB. Example files
and their expected hashes live in `packages/shared/package-fixtures/`.

`POST /api/teams/export` (admin scope) writes the whole installation, or the
bots named in `botIds`, as a team manifest, or as Markdown with
`"format":"package"`.
