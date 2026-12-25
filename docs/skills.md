# Skills

The app keeps one list of skills (`<data>/app-skills`), and every bot has a
switch for each of them. There are no copies per bot. **Settings > Skills** is
that list, for all bots or for one; a bot's Skills row opens it on that bot.

- **A new skill is off**, except one a bot wrote (on for that bot) or was asked
  to add (on for the bot meant). **Every bot** turns one on for all of them,
  later bots too; a bot can still be switched off.
- **Same name:** the same text is one skill. Another text under a taken name
  comes in with where it came from in its name (`code-review-codex`).
- **The scan** looks for a download piped into a shell, invisible characters and
  long encoded blobs, in SKILL.md and the files beside it. A flagged skill is in
  the list and reaches no bot until a person has read it.
- **Person-only** skills (`disable-model-invocation: true`) start with `/name`
  and are never listed to a bot, on any engine.
- **Files:** a skill keeps the text files of its folder. Links, files with
  another hard link, credential or session files (`token.json`, `secrets/`,
  `*.env`) and files holding a provider key stay out.
- **Changed on disk:** the app's copies are read-only; one whose files changed
  outside the app reaches no bot.

## What a turn is told

A skill switched on or off counts from the bot's next turn, and the start of the
conversation stays exactly as it was, so the provider's prompt cache keeps
working. Using a skill, or time passing, changes nothing there either.

The engine lists the skills itself wherever it can. The app links them into the
conversation folder's `.claude/skills` and `.agents/skills`; for Pi it names each
folder, and for Grok it copies them into a plugin folder of its own
(`<data>/skill-plugins`). Who tells the model about a switch:

| Engine (version checked) | On | Off |
|---|---|---|
| Claude Code (2.1.354) | the engine, after `reload_skills` | the app |
| Codex (0.179.0) | the engine, after `skills/list` with `forceReload` | the engine |
| Grok (1.0.116) | the engine, after `_x.ai/internal/reload_skills` | the engine |
| DeepSeek (0.3.0), Kimi (2.11.0) | the engine | the engine |
| Pi (1.11.0), model with `supportsMidConvoSystemMessages` | the engine | the engine |
| Pi, any other model | the app | the app |
| Copilot (1.0.129), Gemini (0.74.1), OpenCode (1.19.6), Qwen (0.31.1) | the app | the app |
| A model without an engine | the app | the app |

Where the app tells it, one short line goes with the newest message: "Skills now
on too", "Skills on again" or "Skills now off". An engine that would put a changed
list into its start keeps the folders the conversation began with. That list is
renewed when the conversation is compacted, when the bot, engine or folder
changes, and when the app restarts.

DeepSeek, Kimi, Copilot, Gemini, OpenCode and Qwen list only the skills of the
folder they work in. In a project folder they get the app's own list instead, as
a model without an engine does. So do Antigravity, Cline, Cursor, Droid, Hermes
and Muse Code, which could not be tried. That list holds about 4,000 bytes of
descriptions, the least used cut first.

A bot is not told about a skill that was never on for it. When the person asks for
that skill by name, the bot opens it with `read_skill` and follows it for that job,
and it stays off.

`skill-switch-prompt.e2e.test.ts` compares the requests before and after a switch.
`DUSK_LIVE_ENGINE_FOLDER` names a folder with the real engines, each in
`<name>/node_modules/.bin`, and has it try those too, against a stand-in provider
and without a sign-in. `DUSK_LIVE_ENGINES=codexReal,piReal` picks some.

## The AI tools' own folders

A bot's own chat does not load the person's own skill folders:

| Engine | How it is kept out |
|---|---|
| Claude Code | `--setting-sources project` leaves `~/.claude` out |
| Codex | `skills.config` with each path and `enabled: false`, for that thread only |
| Pi | `--no-skills` |

Skills in a project's own folder still load for work there, and a bot's switch
turns one of those off too.

## Coding threads

What the threads a bot opens for itself work with is a choice per bot, **Coding
threads use** (`threadsUse`), under **Skills** on the Advanced tab of the bot's
panel. A bot changes it with the Action `bot.set-threads-use`.

- **AI apps' skills** (`engine`, the default): what the engine would load if
  the person started it in that folder, on the device the thread runs on. The
  app's list, its scan and the bot's switches do not cover these.
- **This bot's skills** (`bot`): the same skills as in the bot's own chat.

With either one the project's own skills load, and so do the skills the bot names
when it opens the thread. A person-only skill is never listed.

| Engine | What `engine` adds |
|---|---|
| Claude Code | `skills`, `commands` and `agents` of `~/.claude`, linked into `<data>/claude-own-setup` and given with `--add-dir`; the plugins that are on, named in the turn's settings |
| Codex | its own skills and plugins load by themselves; only person-only skills are switched off |
| Pi | `--no-skills` is left out |

On Claude Code `engine` also brings what approves by itself in
`~/.claude/settings.json`: the allow rules, the extra folders, and hooks that
approve, a plugin's too. So a command you allowed there runs unasked in the
thread, also when the bot asks first. The bot's approval level still sets the
mode, so `defaultMode` is not taken. A plugin's MCP servers are not started.

The other engines keep what they load by themselves, and only lose the bot's
skills. An engine that works without files always uses the bot's skills. On a
Team Cloud the server's own folders are not the person's, so nothing is added.

## A bot's workspace folder

A folder with a `SKILL.md` put into `<data>/workspaces/<bot>/skills/` joins the
list, off: anything with a shell there could have written it.

## Import and update

The app finds the skills in the folders of Claude Code, Codex, Gemini CLI,
Windsurf, OpenHands and Pi on the device it runs on, also inside plain folders
up to six deep. One without a name takes its folder's, one without a description
its first line. An imported skill remembers every folder that holds it, on every
device, and the text last seen there. **Update** shows when one of those folders,
on a device that is online, holds a text that is neither that one nor the list's;
it replaces the text and keeps every switch. One changed in the app since asks
first. When the originals are gone the skill stays.

How often a skill was used comes from `skillUsage` in `~/.claude.json`; the
other apps count nothing.

## Asking a bot

Every bot does all of this with `manage_bot_skills`: list, import, add from a
link, update, switch on or off, remove; for itself, for any bot it may manage,
on any device, or for "everyone". It is done at once, with one line and Undo in
the chat.

- It asks first when a skill it removes is on for other bots, and when an update
  would replace changes made in the app. Only a later message is a yes.
- It acts on the person's own message. After reading a page, a mail or another
  bot's text in that turn it imports, updates, adds, switches on and removes
  nothing. A `git pull` or `git fetch` alone still lets it import and update.
- Undo puts back everything that line changed, or nothing when one part can't be.
  A skill it added stays in the list, off where it was switched on, when another
  bot has it on by then or a device can't be asked.
- A link the person did not type comes in off, until the person says yes.
- `skill_manage` changes a skill's text: one a bot wrote, or any the person names.

## Several devices

The list is on the home device, with a copy on every other one; the files
follow by their hash. Switches belong to the bot, so they stay where the bot is.
Without a home, each device has its own list. When one is picked the lists are
joined, and each bot keeps exactly the skills it had on. "Every bot" stays on for
a skill that had it on either device: later bots get it, and the bots that did
not have it keep it off.

## Skills from before the one list

The library, the imported copies and each bot's own skills move into the list
once, at the first start. Each bot keeps exactly the skills it had. The old
files stay in `<data>/app-skills/before`.
