# Skills

The app keeps one list of skills (`<data>/app-skills`), and every bot has a
switch for each of them. There are no copies per bot.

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

A turn lists the skills that are on in about 4,000 bytes of descriptions, the
least used cut first, and links them into the conversation folder's `.claude`,
`.agents` and `.grok` skills. A bot finds one that is off with `read_skill`
and a query.

## The AI tools' own folders

Bots do not load the person's own skill folders:

| Engine | How it is kept out |
|---|---|
| Claude Code | `--setting-sources project` leaves `~/.claude` out |
| Codex | `skills.config` with each path and `enabled: false`, for that thread only |
| Pi | `--no-skills` |

Skills in a project's own folder still load for work there, and a bot's switch
turns one of those off too.

## A bot's workspace folder

A folder with a `SKILL.md` put into `<data>/workspaces/<bot>/skills/` joins the
list, off: anything with a shell there could have written it.

## Skills from before the one list

The library, the imported copies and each bot's own skills move into the list
once, at the first start. Each bot keeps exactly the skills it had. The old
files stay in `<data>/app-skills/before`.
