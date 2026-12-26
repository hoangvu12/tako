# Computer use and browser use

Where a bot can work on a screen and on web pages, and what does the work there.

| Where | Screen and apps | Web pages |
| --- | --- | --- |
| A Windows PC of the person with the Tako app open, this one or another | agent-desktop, shipped with the Windows app | `agent-browser` on that PC |
| A Mac or Linux computer of the person | not yet: only the Windows app has the bar and Stop. `run_command` works there for commands and files | the bot's built-in browser |
| A virtual computer: Docker here, the person's server, E2B | the control program inside the desktop image ([bot desktop](../deploy/bot-desktop/README.md)) | `agent-browser` with that computer's Chromium |
| No computer | nothing | the bot's built-in browser ([packaging](browser-packaging.md)) |

A server without the app has no screen a bot could use: nobody could see or stop the bot there.

## What a bot is told

- `select_computer` lists every computer with its state. A Mac or Linux computer is in the list and says that its desktop
  can't be controlled yet, so a bot can tell the person instead of trying.
- On a device the bot gets `desktop_observe`, `desktop_act` and `run_script`, plus the `agent_browser_*` tools
  (`apps/server/computers/computer-tools.ts`). A device is reached over the device link, or directly when the bot's own
  server runs on it.

## Permission and Stop

- The person is asked once per bot and computer, at every approval level: Deny, Allow for this chat, Always allow. The
  answer is kept on the computer it is about (`computer-use.json` in its data folder), and that computer checks it before
  every call, as the bot's own server does.
- While a bot uses the PC, the app shows a bar with the bot's name on it. Its Stop button and Esc end the running call and
  everything it started, and release held keys and buttons. A stopped chat gets no further call in that turn. The next
  turn asks again after Allow for this chat, and goes on without a question after Always allow.
- A bot can read Tako's own windows but not press or type in them, or it could answer the questions meant for the person.
  A call that names such a window or an element in it is refused before it runs, and `stop-guard.cs` drops the bot's real
  mouse and keys over them. The person's own input, also through Screens, carries a mark and passes.
- The server never controls a screen without the app's yes to each call (`computer-use/begin`), so an app without these
  commands counts as `unsupported`.

## Where the code is

| Part | Folder |
| --- | --- |
| Bar, Stop, Esc, waiting for a quiet moment | `apps/desktop/computer-use/` |
| Permission file, agent-desktop's sessions, tool list | `apps/server/computers/device-control/` |
| Choosing a computer, reaching it, what the bot reads | `apps/server/computers/` |
| Types both sides share | `packages/shared/computer-use.ts` |

agent-desktop's version and checksum are in `scripts/prepare-agent-desktop.mjs`. The app never downloads or updates it by
itself.
