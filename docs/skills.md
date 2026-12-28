# Skills

A bot works with two kinds of skills in its own chat, both on its **Skills**
page (Advanced tab of the bot's panel):

- **Its own:** skills it wrote, was asked to add, or came with. Each bot has its
  own list (`<data>/skill-state/<bot>/own-skills.json`, texts in
  `<data>/app-skills/files`), with a switch for each.
- **The AI app's:** what Claude Code, Codex or Pi finds in its own folders. One
  switch per bot, **Use the AI app's skills**, on for a new bot.

About its own skills:

- **The scan** looks for a download piped into a shell, invisible characters and
  long encoded blobs, in SKILL.md and the files beside it. A flagged skill reaches
  no bot until a person has read it.
- **Person-only** skills (`disable-model-invocation: true`) start with `/name`
  and are never listed to a bot, on any engine.
- **Files:** a skill keeps the text files of its folder. Links, files with
  another hard link, credential or session files (`token.json`, `secrets/`,
  `*.env`) and files holding a provider key stay out.
- **Changed on disk:** the app's copies are read-only; one whose files changed
  outside the app reaches no bot.
- **Editing:** the page of a skill shows each of its files, with **Edit** beside
  each. A saved file counts from the bot's next turn.
- **Changes:** the same page lists what the bot or a person changed in the last 30
  days, line by line. **Roll back** returns every file to how it was before that
  change, so it also undoes the changes made after it. A roll back is a change in
  the list too. The list starts empty for a bot that moved to another device.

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
`TAKO_LIVE_ENGINE_FOLDER` names a folder with the real engines, each in
`<name>/node_modules/.bin`, and has it try those too, against a stand-in provider
and without a sign-in. `TAKO_LIVE_ENGINES=codexReal,piReal` picks some.

## The AI app's skills

The engine finds these itself and reads them live; nothing is copied, so a file
that changes counts from the bot's next turn. The switch is the bot's field
`engineSkills` (absent is on). A bot changes it, when asked, with the Action
`bot.set-engine-skills`.

| Engine | On | Off |
|---|---|---|
| Claude Code | `skills` of `~/.claude`, linked into `<data>/claude-own-skills` and given with `--add-dir` | `--setting-sources project` leaves `~/.claude` out |
| Codex | its skills load by themselves; only person-only ones get `enabled: false` in `skills.config` | each path gets `enabled: false`, for that thread only |
| Pi | `--no-skills` is left out | `--no-skills` |

- Pi can't leave out a single skill it found. When one has to go (a switched-off
  one of the folder, or one with the name of the bot's own), it gets `--no-skills`,
  each remaining skill of the folder, the bot's own, and the person's skills
  folders whole: of two with one name Pi keeps the first.
- The other engines have no switch and keep what they load by themselves.
- A chat from Telegram or Discord never gets the AI app's skills.
- Typing `/` offers them too. A person-only one starts with `/name`.

Skills in a project's own folder load for work there, and the bot's Skills page
can turn one of those off.

## Coding threads

What the threads a bot opens for itself work with is a choice per bot, **Coding
threads use** (`threadsUse`), under **Skills** on the Advanced tab of the bot's
panel. A bot changes it with the Action `bot.set-threads-use`.

- **AI apps' skills** (`engine`, the default): what the engine would load if
  the person started it in that folder, on the device the thread runs on. The app's
  scan and the bot's switches do not cover these.
- **This bot's skills** (`bot`): the same skills as in the bot's own chat.

With either one the project's own skills load, and so do the skills the bot names
when it opens the thread. A person-only skill is never listed.

| Engine | What `engine` adds |
|---|---|
| Claude Code | `skills`, `commands` and `agents` of `~/.claude`, linked into `<data>/claude-own-setup` and given with `--add-dir` |
| Codex | its own skills and plugins load by themselves; only person-only skills are switched off |
| Pi | `--no-skills` is left out |

A plugin's MCP servers are not started.

The other engines keep what they load by themselves, and only lose the bot's
skills. An engine that works without files always uses the bot's skills.

## A bot's workspace folder

A folder with a `SKILL.md` put into `<data>/workspaces/<bot>/skills/` joins the
bot's own skills, off: anything with a shell there could have written it.

## Asking a bot

Every bot does this with `manage_bot_skills`: list, add from a link, switch on or
off, remove; for itself or for any bot it may manage, on any device. It is done at
once, with one line and Undo in the chat.

- Switching one of its skills on for a bot that has none of that name gives that
  bot a copy.
- It acts on the person's own message. After reading a page, a mail or another
  bot's text in that turn it adds, switches on and removes nothing.
- Undo puts back everything that line changed, or nothing when one part can't be.
- A link the person did not type comes in off, until the person says yes.
- `skill_manage` changes a skill's text: one a bot wrote, or any the person names.
- The Actions `skill.changes`, `skill.edit-file` and `skill.roll-back` do what the
  skill's page does.

A bot's skills and its switch live where the bot lives, and go along when it
moves and into a backup.

## Skills from before

Until 1.1 the app kept one list for all bots. At the first start each skill of it
goes to the bots that had it on. One that was on for none goes, off, to the bot
that made it, else to the main bot, or where that one lives on
another computer to the first bot here. Unchanged copies imported from another AI app
are dropped, and the list is deleted.
