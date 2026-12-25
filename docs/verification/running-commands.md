# Running commands: what a bot runs, what it prints, and Stop

A chat lists the commands its bot's AI runs in its own shell, once they have run for 5 seconds, beside the bot's
background jobs. Each has its output and, while it runs, a stop that leaves the turn going.

## Automated checks

```sh
pnpm exec vp test run apps/server/running-commands.e2e.test.ts apps/server/command-text.test.ts apps/server/drivers/codex.test.ts apps/server/jobs
```

## In a fixture

A scripted `Bash` call with `"run": true` really runs its command, as Claude Code does in the foreground. The command
prints a made-up key, which must not reach the API.

```sh
FAKE_CLAUDE_TOOL_CALLS='[{"name":"Bash","run":true,"input":{"description":"Count","command":"echo key sk-ant-api03-madeupmadeupmadeup; i=0; while :; do i=$((i+1)); echo tick $i; /bin/sleep 1; done"}}]' \
  node --experimental-strip-types scripts/control-tako.ts launch
```

Second terminal:

```sh
URL=http://127.0.0.1:PORT
pnpm control:Tako new-bot --name Pepper --url $URL
pnpm control:Tako send --bot BOT_ID --text "Count for me" --url $URL
sleep 7; curl -s $URL/api/bots | grep -o '"commands":\[[^]]*\]'
curl -s $URL/api/threads/THREAD_ID/commands/COMMAND_ID/output
sleep 3; curl -s $URL/api/threads/THREAD_ID/commands/COMMAND_ID/output
curl -s -X POST -H "origin: $URL" $URL/api/threads/THREAD_ID/commands/COMMAND_ID/stop
pnpm control:Tako wait --bot BOT_ID --timeout 30 --url $URL
curl -s $URL/api/bots | grep -o '"commands":\[[^]]*\]'
```

Expected:

- One command labelled `Count`, `"state":"running"`, `"canStop":true`. Its `command` and its output show
  `«redacted … chars»` where the key was.
- The second output has more ticks than the first.
- The stop answers `{"stopping":true}`, the wait `settled` with the bot's reply, and the command is listed as
  `"state":"stopped"` with an `endedAt`. Its output can still be read.

**What it does not prove:** a real Claude or Codex. Check those with a signed-in one of each: a 60-second command in the
foreground and a dev server in the background, read and stopped, then the same from a second linked device. On Windows,
look closely at a Claude command's output, whose file sits in another folder there.

**Cleanup:** Ctrl-C the launcher.
