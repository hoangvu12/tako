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

- Each computer has one choice on Settings > Permissions, the same for every bot: Always allow, Ask every time (the start)
  or Never allow. On Ask every time the person is asked once per chat, except in Full access: Deny, Allow for this chat,
  Always allow, which sets that computer to Always allow for every bot. The choice and the answers are kept on the
  computer it is about (`computer-use.json` in its data folder), and that computer checks it before every call, as the
  bot's own server does.
- While a bot uses the PC, the app shows a bar with the bot's name on it. Its Stop button and Esc end the running call and
  everything it started, and release held keys and buttons. A stopped chat gets no further call in that turn. The next
  turn asks again after Allow for this chat, and goes on without a question after Always allow.
- A bot can read Tako's own windows but not press or type in them, or it could answer the questions meant for the person.
  A call that names such a window or an element in it is refused before it runs, and `stop-guard.cs` drops the bot's real
  mouse and keys over them. The person's own input, also through Screens, carries a mark and passes.
- The server never controls a screen without the app's yes to each call (`computer-use/begin`), so an app without these
  commands counts as `unsupported`.

## The bot's mouse on the screen

- The app draws the bot's own arrow, in the bot's colour, where the bot acts, for apps and for web pages. It hops there in
  90 ms, lands as a dot and sends out a ring at a press. Its name shows only while several bots use the computer.
  It goes some seconds after the last action. The person's own mouse stays theirs, and clicks go through the drawing.
- It stands right above the window the bot acts in, so a window covering that one covers it too. It moves with that window
  and goes when the window is minimized.
- For an element from a snapshot it sets off to where the snapshot saw it, so it is there before the press. agent-desktop
  looks the place up again beside the press, and the ring comes with that answer. An element from `find` has only that
  second look, which comes just after the press.
- No capture contains it: a bot's screenshots don't, and Screens and the live view draw it themselves from the place the
  computer sends (`computer-pointer`), so it is there once.
- On a web page it shows only while the bot's tab is the one in front. Tabs of a bot open behind the person's.
- The server asks the app for the place on the screen (`computer-use/point`); `stop-guard.cs` works it out from the window
  or from the page's area in the browser's window.

## Where the code is

| Part | Folder |
| --- | --- |
| Bar, Stop, Esc, waiting for a quiet moment, the bot's mouse | `apps/desktop/computer-use/` |
| Permission file, agent-desktop's sessions, tool list | `apps/server/computers/device-control/` |
| Choosing a computer, reaching it, what the bot reads | `apps/server/computers/` |
| Types both sides share | `packages/shared/computer-use.ts` |

agent-desktop's version and checksum are in `scripts/prepare-agent-desktop.mjs`. The app never downloads or updates it by
itself.
