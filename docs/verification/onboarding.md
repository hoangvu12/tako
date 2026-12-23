# Welcome flow

The first run is up to three calm screens with back and a progress bar: the hello
("Wah! Meet Takodachi", one Get started button; the free model warms up meanwhile)
and one AI choice, then the person's skills. The AI choice offers the AI already signed in on this
computer in one tap ("Use the Claude you're already signed into"), free
models, and "Use my plan": a grid of the AIs this server knows from ChatGPT,
Claude, Grok, Antigravity, Cursor, GitHub Copilot, OpenRouter and a local model
(`aiTiles` in `funnel.ts`), plus more providers or an API key. Where the AI apps
on this computer have skills the app does not, "Bring your skills" comes last
(`SkillsStep.tsx`): what is ticked is on for the bot whose chat opens. An account is a step only
where the install requires one, and a run on its way to dusk cloud keeps its
checkout and making steps; where the bots live, bringing in from other apps,
the phone and the Mac's permissions are not steps. A run saved on a retired
screen resumes on the AI choice. It ends in Dusk's chat: one message, a "What
should we start with?" card with three first jobs and Something else, and
chips for what is still missing (Connect an AI, Connect email & calendar,
Connect your phone, Try cloud), all gone once the person writes. Dusk becomes
Chief only when there is no existing Chief. Which steps, in which order, are
in `apps/web/src/components/onboarding/funnel.ts`. The packaged app's account gate
(`apps/web/src/components/account-gate`) still comes before the app itself.

On a Mac the desktop app asks for no system permission during the first run:
Accessibility and Screen Recording are asked by the card in a chat when a bot
first needs this Mac, the microphone by the mic button, and a Mac never posts
system notifications. Grok Bot exports in Downloads are not read until the
person opens Settings → General → Bring in from other apps.

Headless walk (Nov 13 2026): `~/.playwright-mcp/funnel-sheet.png`, both cases
(nothing signed in; Claude already signed in) on a fresh fixture with a fake
desktop bridge and staged AI list.

The current offline checks are:

```sh
pnpm exec vp test run apps/web/src/components/onboarding/WelcomeFlow.test.ts apps/web/src/components/onboarding/WelcomeGate.test.ts apps/web/src/components/onboarding/ConnectAi.test.ts apps/web/src/components/onboarding/funnel.test.ts apps/web/src/components/HelperIntro.test.ts apps/web/src/lib/default-bot.test.ts apps/server/routes/helper-followup.test.ts apps/desktop/system-name.test.mjs apps/web/src/components/CardHint.test.ts
```

They cover navigation, AI readiness and sign-in errors, talking-style saves,
Chief assignment without replacement, replay and hosted-session gating. The helper tests cover
first-message chips and a follow-up written once for the helper's own person.
These use synthetic accounts and do not prove real provider authentication or
native Electron permissions.

For a manual renderer pass, launch the isolated full-app fixture following
[Chat UI](chat-ui.md):

```sh
node --experimental-strip-types scripts/control-dusk.ts ui launch
```

Use only its printed handle and preview URL. Add `?onboarding=1` to the
`threads` preview URL to play a brand-new install. With that launch still up,
`node --experimental-strip-types scripts/verify-onboarding-ui.ts <handle>`
walks the browser's two screens (the welcome, then Connect an AI with the fake
Claude already connected) into the Chief's chat, through a failed and a slow
completion save, and sends the first message. The welcome can no longer be
replayed from Settings, so the script does not try.

Timed walk (Nov 10 2026, w16/onboarding): a fresh fixture with Dusk renamed
back from the fixture name, the fake engine scripted to answer a price job in
about 4 s, and a headless Chrome with every non-loopback request aborted. From
opening the page to the job's result on screen, with 2 s of reading and 1 s
before pressing Start built in: 12.5 s with a detected sign-in, 17.2 s signed
out (Sign in, paste a code, then the job). Model time in real use is extra and
was not measured. The free-backup state is covered by the component tests
only; the fixture has no OpenCode free model. Stop the fixture launcher with Ctrl-C when finished.

## Providers connected after first launch

```sh
pnpm exec vp test run apps/server/onboarding-model-default.e2e.test.ts apps/server/default-model-selection.test.ts apps/web/src/components/NewBotDialog.test.ts
```

The server tests launch only disposable homes and repository-owned fake engines.
They cover a genuinely signed-out first install, a missing CLI connected later,
and first-send discovery without opening settings. They assert the selected model
in persisted bot records and fake-provider arguments, settled turns and bounded
transcripts. Existing bot choices and explicitly pinned thread models survive
both automatic repair and a restart. Disabled and signed-out engines stay unset.
Guarded messages recheck permissions after held provider discovery before starting.
Pure-picker tests cover API/custom engines, empty catalogs, fallback model options
and organization policy. Dialog tests cover blank saved new-bot templates without
replacing deliberate choices. Real provider authentication and packaged native
installation are not exercised by these offline fixtures.

## Hosted beats and member note (Sep 23 2026)

What each first-run surface depends on, and how it was checked:

| Who opens the app | What they get | Checked by |
|---|---|---|
| Desktop app, own server (full bridge, `remoteClient` present) | The current first run, decided without a new request | `apps/web/src/components/onboarding/WelcomeGate.test.ts`, `apps/web/src/components/onboarding/WelcomeFlow.test.ts` |
| Hosted workspace opened inside the desktop app (reduced bridge, no `remoteClient`) | Treated like a browser: the server is asked | `apps/web/src/components/onboarding/WelcomeGate.test.ts` |
| Browser, admin of a hosted workspace | The first screen only, with the shared-workspace line, then the chat | `apps/web/src/components/onboarding/WelcomeGate.test.ts`, `apps/web/src/components/onboarding/WelcomeFlow.test.ts`, `apps/web/src/lib/onboarding.test.ts` |
| Browser, hosted member (no admin scope) | No welcome flow; one dismissible note kept in browser storage; no first-conversation spotlights | `apps/web/src/components/onboarding/WelcomeGate.test.ts` |
| Browser, client-scope session on a server that is not hosted | Nothing new: the flow does not open itself (it could not be saved); Settings replay and spotlights as before | `apps/web/src/components/onboarding/WelcomeGate.test.ts`, `apps/web/src/lib/onboarding.test.ts` |

On a fresh `ui launch` fixture, the recipe above still passed end to end
through the new session check. In the same fixture browser, a client-scope
paired session with the server's onboarding record reset got no welcome flow.
That run also showed the member note, which review then limited to hosted
workspaces (the fixture is not hosted). The hosted-only rule is covered by the
tests above, not by a rerun. In that run, "Got it" made no `/api/config`
write, and the note stayed away after a reload. Screenshots are in `.dusk-scratch/verify-evidence/onboarding/`.

Not covered here: the real Electron preload bridge and a real hosted tenant's browser. The hosted beat set was rendered
from a temporary preview entry, not reached through a hosted sign-in.

## Bring what you already use (Oct 16 2026)

Bots and memory another AI tool keeps on this computer, brought in with one
button: in Settings → General → Bring in from other apps, and offered by
Dusk's first message as a chip when its look around finds some within two
seconds. Desktop app only. Skills have their own import, in the first run and in
Settings → Skills ([skills](../skills.md)), and its MCP servers are in every bot's list without
bringing them in ([MCP servers](../custom-mcp-servers.md#the-mcp-servers-of-your-own-ai-apps)).

```sh
pnpm exec vp test run apps/server/setup-import.test.ts apps/server/app-skills/list.test.ts apps/server/toml-lite.test.ts apps/server/routes/setup-import.test.ts apps/server/setup-import.e2e.test.ts apps/web/src/components/ImportSettings.test.ts apps/web/src/components/HelperIntro.test.ts apps/web/src/lib/setup-import.test.ts
```

Every test builds its own temporary home; none reads the real `~/.claude`,
`~/.codex` or other dotfiles. The detector test plants credential, session,
history and transcript files holding a sentinel, records every path the step
touches, and checks that none of them was listed or opened and that the
sentinel reaches no answer, own MCP server or copied skill. The route test
refuses a paired device, a service loopback and a hosted or Cloud server; the
end-to-end test runs the real server from `launchVerificationServer` against a
planted home, as the desktop app runs it (`DUSK_TEST_DESKTOP_OWNER_TOKEN`), checks
that a headless server (`tako serve`) refuses the step, and checks that imported skills reach only the bots they are on
for, in their turn's index, task folder links and `/name`, and that a bot can
switch one off for itself. The rows, working, failed
and with their result, are covered in Settings by
`apps/web/src/components/ImportSettings.test.ts`; the chip by
`apps/web/src/components/HelperIntro.test.ts`. Not covered here: the packaged Electron
window itself.

## First-run state checks

```sh
pnpm exec vp test run apps/web/src/lib/onboarding.test.ts apps/web/src/lib/welcome-draft.test.ts apps/web/src/lib/default-bot.test.ts apps/web/src/components/onboarding apps/web/src/components/HelperIntro.test.ts apps/web/src/components/AppNotices.test.ts
```

The current flow components cover first-run state and replay. The
retired Chief selector, app tour, first-conversation spotlight component and Meet
Dusk popup have no current renderer fixture; their removed tests must not
be treated as acceptance evidence.

## Island and dock

On the desktop app on a Mac (the island bridge reports `available`), the island at the notch and the bot dock at the
right edge come on as the first run ends, both on by default (`AMBIENT_DEFAULTS` in `apps/desktop/ambient-state.mjs`);
their switches are in Settings → General. Closing the app's window closes them too, until the window opens again. The
notch and dock tour (`IslandIntro`) is in no step and no Settings row: dev builds play it with
`window.duskIslandIntro()`. "Keep the notch on" saves `{ island: true }`, "Just the side dock" saves
`{ island: false, dock: true }`, and leaving with neither puts the island back as it was.

```sh
pnpm exec vp test run apps/web/src/components/onboarding/IslandIntro.test.ts apps/web/src/components/onboarding/WelcomeFlow.test.ts
```

For a look without the app, `pnpm dev` and open `/src/windows/previews/island-intro-preview.html` (fake bridge; `?reduced=1`,
`?fail=1`, `?lang=de`, `?w=760&h=600`). The real island lighting up on a display is not covered by these checks.

## Bring your bots from another app (Nov 12 2026)

On the desktop app, Settings → General → Bring in from other apps → Open looks (within 2.5 s) for bots another
agent app keeps on this computer and, when it finds some, offers each app with what comes over in counts. Progress names each bot as it moves; the done line says what moved and what stayed behind. The first
run does not look. A dusk cloud the desktop app set up gets the same offer as a step of its own first run (`bring`).

| App | Read from | Becomes |
|---|---|---|
| OpenClaw (and Clawdbot, Moltbot) | `~/.openclaw` (`$OPENCLAW_STATE_DIR`, `~/.openclaw-<profile>`, `~/.clawdbot`, `~/.moltbot`, `~/.moldbot`); `agents.list` (2026.3) or `agents.entries` (2026.11) in the JSON5 config; each workspace | one bot per agent: SOUL.md as its soul, IDENTITY.md's name, creature and vibe; MEMORY.md, USER.md, AGENTS.md, TOOLS.md and the newest 30 daily notes as memory; workspace and shared skills; HEARTBEAT.md as a 30-minute routine; cron jobs from `cron/jobs.json` or the `cron_jobs` table of `state/openclaw.sqlite` |
| Hermes Agent | `~/.hermes` (`$HERMES_HOME`) and each real `profiles/<name>` | one bot per profile: SOUL.md plus the chosen personality as its soul, `memories/MEMORY.md` and `USER.md` (§ entries) as memory, its own skills (not the bundled ones in `.bundled_manifest`), `cron/jobs.json` |
| Grok Bot | exports in `~/Downloads`, its roster's names | exports move as before; bots without one are named with a link to the move in Grok bot itself |
| your earlier dusk bot | a `~/.openmausbot` or `~/.opengrokbot` left beside the data folder in use | each bot but the helper and hidden ones, with its memory, skills and routines |

Every bot moves as a package (`trust: "file"`): new bots beside any already here (a taken name is numbered), skills
off until the scan passes them, routines paused, no keys, no connected apps. A bot already moved (its package id is on
a bot here) is named as already here, so a second run adds nothing. Each app's bots land together in one sidebar
section named after it. Logins, keys, sessions, transcripts and chat history (`.env`, `auth*.json`, `credentials/`,
`sessions/`, `state.db`, `messages.db`, `openclaw-agent.sqlite`) are never listed or opened, links are never followed,
nothing in the app's folder is written, and a file that can't be read is skipped and counted.

```sh
pnpm exec vp test run apps/server/bot-move-local.test.ts apps/server/bot-move.test.ts apps/server/routes/setup-import.test.ts apps/web/src/lib/bot-move.test.ts apps/web/src/lib/grok-move.test.ts packages/shared/grok-import.test.ts apps/web/src/components/onboarding/WelcomeFlow.test.ts
```

The fixtures (`apps/server/testing/agent-app-fixtures.ts`) lay out each app's folder as it does on disk, with a sentinel in
every login, key, session and history file; the tests record every path opened and listed. For a look in the real app:

```sh
node --experimental-strip-types scripts/verify-bot-move.ts
```

It launches the isolated fake-engine fixture as the desktop app's own server, plants OpenClaw 2026.3, Hermes Agent and
a left-behind `~/.openmausbot` in its temporary home, resets the welcome and prints a `previewUrl` that plays the
first run. Not covered here: the packaged Electron window, and a real OpenClaw or Hermes install of a version other
than the ones the fixtures copy.
