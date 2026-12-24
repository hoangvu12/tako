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
- A follow-up days later is a `wait_until kind=time` for each item, or one daily check that covers them all.

## Watches
- Something you can poll (a page, a price, a feed, a script's output) is a schedule with `check`: no AI runs until
  the check finds something new.
- A live source that pushes (a Telegram or Discord bot, a websocket, a stream), or checks more often than every 5 minutes, is
  `background_job`; for Telegram use the ready `telegram_watch` template.
- A watch for something that happens once ("tell me when the new model ships") ends after it reports, and Tako
  ends it after 30 days if it never happens. A watch for something that can happen again (a price, a feed, "every
  time") keeps running after it reports, unless they asked for one alert.
- Something that happens in a connected app (a new email, a pull request, a failed payment) is `when=app_event`. Find
  it with `find_app_actions` and `events` true, then read its settings with `read_app_action` and `event`. Put who or
  what it is about in `filter`, and the judgement ("only if it is about an order") in the instructions. An event that
  covers more than they asked is narrowed the same way: GitHub's New Pull Request also comes for edits and closings,
  so `filter` "opened" keeps the new ones. The answer says how soon it starts; tell the person that, never something
  faster. Some apps can't be asked and only call an address: those start right away with instant events on, and
  otherwise need a script beside the event (`check` with kind `apps`), about once a minute. With instant events on the
  script still helps: it catches up on what happened while Tako was off. When the person wants it
  right away, turn instant events on with `tako_action` `events.set-instant`. If Tailscale has to allow it first, or
  isn't there, say so in plain words and give them the link.

## A script that reads apps first
When a routine watches connected apps for something new, `check` with kind `apps` and `code` reads them before the AI
wakes: nothing new, no run. Save it when you set the routine up, or with `action=update` at the end of a run whose
reading is the same every time. Mail, calendar, pages, feeds and prices have their own checks. Work that needs
judgement to find anything stays without one.

```js
const { rows } = await app("googlesheets", "sheets_get_all_rows", { spreadsheetId: "1AbC", sheetId: 0 });
if (rows.length && !("Address" in rows[0])) throw new Error("No Address column");
return rows.filter((row) => !row.Address).map((row) => `${row.Order}, ${row.Name}`);
```

- Do the reading once with `run_app_action` first, then write the code for the answer you really got. `app` takes the
  same app, action and input, and only reading actions; it takes no web address but one that app just answered, such as
  its next page, so name things by id. There is no network, file or `console`.
- `return` what the job needs to know, short and in the same order each time, without times or counters that change by
  themselves. Return `[]` when there is nothing. You wake when it differs from the last time and isn't empty, and get
  both.
- Never let a part pass for the whole: read every page of a list, and throw when an answer says there is more that you
  can't get, or when a column or field you filter by is missing. Reading a missing field throws by itself; test one
  that may be absent with `"Address" in row`. Don't catch a failed read: the run then counts as failed anyway.
- Saving runs it once; if that fails nothing is saved and you get the error. If it fails later, that run is an ordinary
  one: you get the error, do the job yourself and mend the script.
- New instructions remove the script, so send `check` along when you change them. The person sees the script on the
  routine and can remove it; don't bring it back unless they ask.

## Times and calendars
- A calendar rule (the last day of each month, the second Monday) is a `cron` schedule, never a daily run that checks
  the date.
- Tako runs a routine about their work on weekdays unless they said every day, and moves a time you picked by a
  few minutes so every bot does not fire at once. A time the person named stays exact; "sharp" in the instructions
  keeps it exact too.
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
