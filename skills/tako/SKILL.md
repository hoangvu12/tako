---
name: tako
description: "Running Takodachi's command tools from your shell with tako: the commands, how to chain them, exit codes, and what stays a tool and why. Read it before your first tako command in a chat."
---

# The tako command

`tako <command> --field value` runs one Takodachi tool under this turn's own access, with the same checks, limits and
refusals as the tool. The command is the tool's name with dashes; its fields are flags with dashes.
It runs in your own shell only: run_command, vm_exec and other computers don't have it.

## Finding and reading a command
- `tako help` lists every command you have here; `tako help <command>` gives its description and flags.
- `tako find <words>` names the commands that fit what you want to do.
- A command with one required text field takes it as a bare word: `tako read-file notes.md`.

## Flags
- Text, numbers and enums: `--name value` or `--name=value`.
- Booleans: `--flag` for true, `--no-flag` or `--flag=false` for false.
- Lists: repeat the flag (`--ids a --ids b`) or pass JSON (`--ids '["a","b"]'`). Objects take JSON: `--schedule '{"type":"daily","time":"09:00"}'`.
- `--json` prints the result as JSON: data for the lookups that have it (list-bots, list-threads), `{"text": ...}` for the rest.

## Exit codes
- 0: done; the result is on stdout.
- 1: the command ran and failed; why is on stderr. Fix the input and run it again.
- 2: the command line was wrong (an unknown flag, a missing value). `tako help <command>` shows the right one.
- 3: refused here: it is not a tako command in this conversation. Do not retry it in the shell; call the tool instead.
- 4: this turn's access has ended. Nothing ran; the next turn gets new access.

## Chaining
Run several commands in one shell call, and use data from one in the next:
- `tako list-bots --json | jq -r '.bots[].id'`, then `tako get-bot --bot <id>` for the ones you need.
- `tako trigger-info --action list && tako skills-list`: two lookups in one call.
- A loop over `tako list-threads --json` checks each thread's state without one tool call per thread.
Keep a chain to reads and quiet changes; anything that reaches a person or asks them is a tool (below).

## Commands
- Look things up: list-bots, get-bot, list-devices, list-threads, read-thread, list-rooms, list-room-targets, list-documents,
  list-engines, list-models, usage-limits, assignment-status, trigger-info, list-waits, list-tracked-tasks, skills-list,
  read-skill, list-team-setup, list-team-library, tell-me-about, read-file, read-pages, list-unread-notifications.
- Search and research: web-search-many, x-search, research-search, research-endpoint, research-call, extract, decide,
  session-search, recall-memory.
- Quiet changes: create-document, update-document, create-tracked-tasks, update-tracked-tasks, trigger, delete-trigger,
  wait-until, cancel-wait, memory-update, skill-manage, manage-bot-skills, start-thread, message-thread, stop-thread,
  close-thread, retry-thread, manage-room, background-job, create-bot, commitment, assignment-control,
  mark-notifications-read. Some show up only where they apply.
- tako-action looks things up only: `--search <words>`, or `--action <id>` for an Action that only reads.

## What stays a tool, and why
- Your turn's own voice and control: set_status, send_message, submit_output, coordinate_bots, react, checklist,
  select_computer. They shape this turn and what the person sees, so they are tool calls.
- Sends to people outside this chat and purchases: message_person, post_to_room, send_voice_note, chat_app_bots, confirm_purchase. The
  host holds each one for the person's approval, which a shell line can't show.
- Secrets and sign-in: request_credential, use_secret, request_sign_in, fill_login, connect_ai_key, vault_contact. A
  secret never passes through your shell.
- Cards: show_widget, show_html, show_ui, show_products, attach_file, propose_profile, propose_model,
  propose_team_setup, propose_bot_deletion. They draw something in the chat.
- Broad powers: tako_action (beyond its lookups), manage_tako, app_settings, mcp_server, run_command, vm_exec. They
  change the app or reach other computers, so each call stays a reviewed tool call.
