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
- A watch for something that happens once ("tell me when the new model ships") ends after it reports, and Takodachi
  ends it after 30 days if it never happens. A watch for something that can happen again (a price, a feed, "every
  time") keeps running after it reports, unless they asked for one alert.
- An app event puts who or what it is about in `filter`, and the judgement ("only if it is about an order") in the
  instructions.

## Times and calendars
- A calendar rule (the last day of each month, the second Monday) is a `cron` schedule, never a daily run that checks
  the date.
- Takodachi runs a routine about their work on weekdays unless they said every day, and moves a time you picked by a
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
