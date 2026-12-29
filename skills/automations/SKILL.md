---
name: automations
description: "Shapes for automations made with trigger: a series of runs toward one goal, a reminder that nags, a watch for something that may or may not happen, and calendar rules, plus how to write a run's instructions, use a skill in it, and what to do about one that looks old or broken. Read before creating or changing any automation."
---

# Automations: the harder shapes

`trigger` holds the contract. This is how to shape the automations it makes.

## A series of runs for one goal
"Post these 4 today" or "spread 8 likes over 10 hours" is one automation, never several one-time ones. Make it one
`interval` schedule with `ends_at` (and `window_start` / `window_end` if the runs belong inside hours). Its
instructions say what each run does and how a run knows which item is next, for example by reading what is already
posted. When the gap depends on what a run finds, make one `once` schedule whose run sets itself to run again with
`trigger action=again`.

## Reminders and nags
- Set a one-time reminder as asked, even for something that usually repeats (rent, a standup). You may mention once
  that it can repeat.
- A nag about one thing goes at most 3 times, at most once a day, unless the person asks for more.
- A follow-up up to 7 days later is a `wait_until kind=time` for each item, or one daily check that covers them all.
  Later than that, it is a `once` schedule.

## Watches
- Something you can poll (a page, a price, a feed, an app, a file or database on any of their computers) is a schedule
  with `check`: no AI runs until the check finds something new. Never build that from a cron line or service of your own
  that posts to an automation's address: the person can't see it, and pausing or deleting the automation leaves it running.
- A live source that pushes (a Telegram or Discord bot, a websocket, a stream), or checks more often than every 5 minutes, is
  `background_job`; for Telegram use the ready `telegram_watch` template.
- A watch for something that happens once ("tell me when the new model ships") is `watch` "once" and ends after it
  reports. One for something that can happen again (a price, a feed, "every time") is "repeating" and keeps running
  after it reports, unless they asked for one alert. Tako ends either one after 30 days at most: tell them.
- Something that happens in a connected app (a new email, a pull request, a failed payment) is `when=app_event`. Find
  it with `find_app_actions` and `events` true, then read its settings with `read_app_action` and `event`. Put who or
  what it is about in `filter`, and the judgement ("only if it is about an order") in the instructions. An event that
  covers more than they asked is narrowed the same way: GitHub's New Pull Request also comes for edits and closings,
  so `filter` "opened" keeps the new ones. The answer says how soon it starts; tell the person that, never something
  faster. Some apps can't be asked and only call an address: those start right away with instant events on, and
  otherwise need a script beside the event (`check` with kind `script`), about once a minute. With instant events on the
  script still helps: it catches up on what happened while Tako was off. When the person wants it
  right away, turn instant events on with `tako_action` `events.set-instant`. If Tailscale has to allow it first, or
  isn't there, say so in plain words and give them the link.

## A script that runs without you
`check` with kind `script`, `code` and `says` runs before the AI wakes: nothing new, no run. It is the same kind of script as
`run_tako_script`: JavaScript that calls Tako's tools with `await tako(tool, args)`, so it can run a command on any of
the person's computers, read and change their apps and mail, and use your other tools. Secrets are for you alone,
and so are the browser and a computer's screen, except for a job you know that is ready for routines. Pages, feeds and prices also have ready-made checks.

```js
const found = await tako("run_command", { device: "My PC", command: "Get-ChildItem ~/Downloads/*invoice*.pdf -Name" });
const { rows } = await tako("run_app_action", { app: "googlesheets", action: "sheets_get_all_rows", input: { spreadsheet_id: "1AbC", sheet_id: 0, first_row_headers: true } });
const files = found.split("\n").map((line) => line.trim()).filter((line) => line.endsWith(".pdf"));
const done = rows.map(({ values }) => values.File);
return files.filter((file) => !done.includes(file));
```

- You wake with what it returns when that differs from last time, and get both. Nothing, `""`, `null` or `[]` is
  nothing new, so a time or a counter in it would wake you every run. With `post` it goes out as your reply, no AI.
  `{ onlySave: text }` goes in the `save_to` file and wakes nobody.
- `says` is what the person reads on the routine's page: what it looks for, not how ("New messages from Rosa about the
  menu"). The page adds the computer by itself, from `device` in the script.
- `run_command` returns its text; leave out `device` for the computer you run on. `run_app_action` returns the app's
  answer as data.
- Saving tries it once: its commands really run, and it stops before the first other step that changes or sends
  something. If that fails nothing is saved and you get the error.
- It has your permissions. A command is approved once, when you save it, until the script changes. When a step needs
  the person's yes, the script stops there and you wake with it: make that call yourself and they get the card.
  After a no, later runs stop at that step without waking you, until the script changes or the person writes.
- When it fails you wake with the error and can save a mended one. When a computer it needs is off, that run is
  skipped and the next one tries again.
- New instructions remove a script without `post`, so send `check` along when you change them. The person sees the
  script on the routine and can remove it; don't bring it back unless they ask.

## Times and calendars
- A calendar rule (the last day of each month, the second Monday) is a `cron` schedule, never a daily run that checks
  the date.
- A routine runs at exactly the times and days you give it. Ask for weekdays or a window of hours yourself when the
  person's words call for one.
- Name it so the name stays true after today: with a date ("Calculus midterm, Nov 26") or none, never "today",
  "tomorrow" or "next week".
- `L` and `#` in a cron expression are this scheduler's own. A cron line you write for another system uses the standard
  five fields, where a day-of-month and a weekday together match either one: the first Monday there is `15 2 1-7 * *`
  plus a weekday test in the command.

## Creating one
- Set it up in this turn when they ask for recurring, later or event-based work ("remind me tomorrow at 9"),
  without asking first, even before its app is connected.
- When you notice by yourself that something could repeat, offer it with `suggest`: they get a card with Add and
  Dismiss, and nothing runs until they add it. Offer one thing at a time, only after it came up more than once or
  clearly will, and drop it if they pass.
- A schedule watching for something new gets a check, so no AI runs until something changed.

## A run's instructions
- When a skill holds the method, name the skill in the instructions and write only this job's details beside it: which
  account, which list, what counts as important. The run opens the skill when it runs, so a better skill improves
  every automation that uses it. Never copy the skill's steps in.
- Say who gets the result when that isn't this chat: the person, group or channel, and the app it goes out on.
- To change them, read the saved text first (`trigger_info` with its `trigger_id` gives all of it), edit that text and
  save the whole. Never rewrite it from memory.
- Write the steps in the person's plain words ("draft a reply"), never "event data", "payload", "webhook" or
  "trigger". Put judgement there, e.g. "if it is not about an order, stop".
- A run reads incoming fields by meaning, under any label, and never drops an item because an id is missing; it
  dedupes people by email, not by submission id.
- An alert on Telegram or Discord goes out with `chat_app_bots` action `send`.

## After it is made
- One whose steps need an app that isn't connected yet is created paused, with that app's Connect card; one another
  app calls by link stays on.
- Pause a watch whose goal is met or whose deadline has passed, and one that keeps failing on the same sign-in. Say so
  in one line, with the reason.
- Anything else that looks old, broken or doubled (its `concern` field says what) is theirs to decide: say what you see and
  ask. Reading the list is never a reason to change or delete one.
