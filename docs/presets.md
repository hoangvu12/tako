# Preset bots

A preset is a named starting point in the review that opens when you add a
ready-made bot from **Templates** (**New bot** itself makes a bot at once,
with no review). Choosing one under **Starting role** fills in the new bot's
name, title, description, standing instructions and look, and when you press
**Create bot** it also brings the preset's skills, playbooks and starter
notes. You can change every field before creating the bot.

Presets come from a team file or a preset file someone sent you. In that
review's **Starting role** list, **Imported presets** come first, then the
built-in roles.

## What a preset holds

A preset is an allowlist. It can carry only:

- a name and a short description;
- the new bot's name, title, description and standing instructions;
- its look: colour, mascot and picture;
- playbooks;
- skills (the `SKILL.md` text only, never scripts);
- starter notes (`MEMORY.md` and topic notes).

It has no field for a model, a folder, a computer, an approval level,
connected apps, MCP servers, a browser, peers or routines. Whatever you have
chosen for those in the review (or in your New bot defaults) stays as it is, so
a preset can never widen what a bot may do. Every stored preset is read
through the same package parser as every import, so a hand-edited preset
still says only what a file may.

## Its skills arrive switched off

The preset's skills are added **switched off**, like every skill in a shared
file. Switch them on on the bot's Skills page after reading them.

The review says so before you create the bot. A preset's
skills and starter notes win over your New bot defaults' own skill or note of
the same name. The bot records where it came from (`installedPackage` with
`presetKey`).

An imported preset can be removed with **Remove from New bot** under the
Starting role list (no confirmation step).

## Adding a preset file

A preset file is added in **Templates → Import** like a team file. The
preview shows the preset bots and any skills the file only offers; **Add
presets** puts the presets in the review's **Starting role** list and changes nothing else. A file with
skills but no bots or presets has nothing to add here and is refused with a
sentence. Adding the same file twice offers its presets once.

## Where presets are kept

`org-library/presets.json` in the data folder: one row per preset (where it
came from, which install it belongs to, the package name and version, and the
preset exactly as the file carried it), plus the skill and playbook
definitions those presets use, so a bot can be made from a preset after the
file is gone.

## HTTP

All admin scope.

- `GET /api/bot-presets` → `{presets: [{id, source: "file", key, name,
  description?, packageName, release, bot, skills: [{name,
  description}], skillsEnabled, playbooks, notes}]}`.
- `DELETE /api/bot-presets/:id` removes an imported preset.
- `POST /api/bots` with `preset: "<id>"` adds the preset's playbooks, skills
  and starter notes to the new bot and stamps it. Name, look and instructions
  are the request's own fields, as for any bot.
- `POST /api/teams/import` adds a preset file's presets and answers
  `{presets: [{id, key, name}], offeredSkills, bots: [], section: ""}`.

See [verification/presets.md](verification/presets.md) for how this is tested.
