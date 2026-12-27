# Connected apps

A bot can work in a person's apps (mail, calendars, chat, documents, CRMs and more) with that person's own accounts.
Everything runs on their own devices, and no call costs anything per use. There are four ways in, all in the
**Connect apps** window:

- **Apps of the list**: 675 apps from the packages of [Activepieces](https://github.com/activepieces/activepieces),
  connected by signing in or with a key from the app.
- **The maker's own server**: an app that runs its own MCP server, signed in to there.
- **A pasted token**, for the apps in `packages/shared/app-tokens.ts`, and Gmail with an app password through the built-in email connector.
- **Any MCP server** by its address ([custom MCP servers](custom-mcp-servers.md)).

An app that has several ways shows up once. A maker's own server comes first when there is one.

## Apps of the list

| Part | Where |
|---|---|
| Accounts: sign-in, keys, renewal | `apps/server/app-accounts/` |
| The list of apps and actions, the packages, running an action | `apps/server/app-actions/` |
| What a bot may do and what waits for the person | `apps/server/app-door/` |

**Signing in.** 57 apps sign in through the sign-in service Activepieces runs for its own open source edition
(`https://secrets.activepieces.com`), under Activepieces' name on the app's consent page. The app sends its one-time code
to that service's page, which hands it to Tako. Tako asks the service to swap it for tokens, and to renew them later, because
only the service holds the client secret. So the service sees the code, the refresh token at each renewal and the tokens in
its answers. It sees no calls to the app: those go straight from the device to the app. The page the person signs in on
opens in their browser; when it can't hand the code back by itself, they paste its address into the window.

**Keys.** 622 apps take a key, a password or an address the person copies from the app. 7 need nothing. Keys go to the
app itself and nowhere else.

**Where accounts live.** On the Home device, sealed in `app-accounts.json.enc` in the data folder (key in `app-accounts-key`).
Linked devices list the accounts and ask Home for access when a bot there needs it; the refresh token stays on Home. Home
renews access 10 minutes before it ends, and once more when an app turns it down. When that fails, the account shows
**Sign in again**. With Home off, the other devices say so and nothing runs.

**Packages.** The list is in the repo (`apps/server/app-actions/catalog/`), with the exact npm registry address and sha512 of
every file an app needs. A device downloads an app's package the first time it is needed there, and a file with another
checksum is refused. The package runs in a process of its own: no environment, no files but its own folder, no programs,
120 seconds a call. `scripts/app-catalog.mjs` makes the list; it loads every package, so it runs in a sandbox only.

**Several accounts.** An app can have any number of accounts, each with a name. A call uses the account the bot names, else
the one picked for that bot, else the app's default, else the only one. When several fit and nobody picked, the bot is told
to ask. A pick that is gone is never replaced by another account.

**What a bot sees.** Four tools on every engine: `find_app_actions`, `read_app_action`, `run_app_action` and `connect_apps`, which
shows the person a card. With Gmail or Google Calendar connected, it also gets plain tools for the common reads and writes,
such as `gmail.search_emails`, `gmail.create_draft` and `googlecalendar.list_events` (`PLAIN_APP_TOOLS` in
`packages/shared/own-apps.ts`). Claude Code finds them by those names; other engines show them as `gmail_search_emails` behind
their own prefix. Each runs one action of the list, under that action's rules.

**App events.** Apps don't wake a bot by themselves. A schedule that checks the app every few minutes does it, or a webhook the app sends.

## Token apps and native sign-ins

A pasted token is checked against the vendor's own "who am I" endpoint, sealed in `app-tokens.json.enc` in the data
folder (key in `app-tokens-key`, both 0600) and added as an MCP server:

- the vendor's own MCP server with the token as a bearer where it takes one (GitHub, Linear, Cloudflare);
- otherwise Tako's own `api_request` endpoint at `http://127.0.0.1:<port>/api/app-tokens/mcp/<id>`, which keeps the
  token in the server, answers only loopback callers with that entry's random 256-bit bearer, and keeps every call on
  the app's own API origin.

Native sign-ins are rows in `packages/shared/native-connectors.json`: a device-code flow (the person types a code on the
vendor's page), a code flow with PKCE, or Trello's token page (the token comes back in the address's fragment, which a
small same-origin page posts to the server). Every code and token page sign-in comes back straight to the server's own
callback, `http://127.0.0.1:<port>/api/app-tokens/callback` (`APP_TOKENS_CALLBACK_PATH` in
`apps/server/app-tokens/service.ts`), matched to its sign-in by a random 32-hex state, once. An OAuth app's registered
redirect must be that address for the port the server runs on. Each row names the env vars that hold the client id and secret, scopes, endpoints, how the client authenticates at the token endpoint (`tokenAuth`: form or HTTP Basic; `tokenBody`: form
or JSON), a check URL (GET or POST) and how bots use the token. `scripts/bundle-server.mjs` bakes exactly the env
names the rows list. Today:

| App | Flow | Redirect | Client env | Notes |
|---|---|---|---|---|
| GitHub | device | none | `TAKO_GITHUB_APP_CLIENT_ID` | GitHub App, not registered yet |
| Google Drive | device | none | `TAKO_GOOGLE_DRIVE_CLIENT_ID`, `_SECRET` | `drive.file` only |
| Notion | code | `http://127.0.0.1:<port>/api/app-tokens/callback` | `TAKO_OAUTH_NOTION_*` | Basic auth, JSON body |
| Linear | code | same | `TAKO_OAUTH_LINEAR_*` | token goes to Linear's MCP |
| Airtable | code | same | `TAKO_OAUTH_AIRTABLE_*` | Basic auth |
| Todoist | code | same | `TAKO_OAUTH_TODOIST_*` | |
| ClickUp | code | same | `TAKO_OAUTH_CLICKUP_*` | |
| Dropbox | code | same | `TAKO_OAUTH_DROPBOX_CLIENT_ID` | PKCE only, no secret; Dropbox's own MCP refuses unreviewed clients |
| Trello | fragment | same | `TAKO_OAUTH_TRELLO_API_KEY` | the API key is public |

Not native, on purpose: Slack and Calendly accept no loopback redirect, Spotify's app is capped at 5 allowlisted
users, and GitLab and Miro already sign in through their own MCP servers. Never add a sensitive or restricted Google
scope to the Drive project.

Signed-in tokens are renewed in the background every 5 minutes when they expire within 10, and again when an app
refuses one mid-call (the call is retried once). When the vendor refuses the refresh token itself, or a pasted token
stops working, the account shows `needsReconnect`; reconnecting with `replaces: <account id>` (on
`POST /api/app-tokens/:app` or `POST /api/app-tokens/:app/device`) keeps the same MCP server name, so every bot keeps
its access. The bot's tool answer names the app and says to reconnect it, or how long to wait when the app is
rate limiting.

## Vendor MCP servers and the client metadata document

`apps/server/connectors/remote-mcp.ts` lists vendors' own MCP servers. They sign in with dynamic client registration, or,
where a vendor registers nobody but supports OAuth client ID metadata documents (Railway, MongoDB Atlas, and Vercel,
which admits only reviewed clients otherwise), with `https://hoangvu12.github.io/tako/oauth/mcp-client.json`: the
fork's GitHub Pages serves it (`MCP_CLIENT_METADATA` in `packages/shared/mcp-client-metadata.ts`) and its only redirect is
`http://127.0.0.1:47615/mcp-oauth/callback`. Run
`node --experimental-strip-types scripts/probe-remote-mcp.ts` to check every row live with no account.

## What each bot may use

Connecting an app makes the account available. What each bot may do with it is set per bot, under **Access** in its settings:

- the switch for connected apps as a whole;
- each app off, **Read**, or **Read & write**;
- all of an app's actions, or an exact list of them.

A bot nobody limited may use every connected app. Once it has a list of apps or actions, an app that isn't on it stays closed.
An app that a bot's switch turns on but its list of actions leaves out gets all of its actions, so a switch that shows an app on always works.

Actions are compared letter by letter when the call is made (`apps/server/app-door/rules.ts`), whatever the bot's list of tools showed.
A list saved with names that no longer exist keeps its app closed until the person picks again; the settings say so.
A raw API call can't be checked against limits, so a limited bot can't make one. Every answer of the door leaves a row in
the decision log, and a refusal never says what else is allowed.

These limits are saved as `composio` (the switch; only `false` means off), `connectorScopes` and `connectorTools`. The names are older than this
version. Renaming one would open every limited bot, because a missing limit means everything is allowed.

**Imported bots** arrive with connected apps off and no actions. Packages and shared teams never carry limits; the
workspace's own private team backup keeps them in the file, and restores the bots with apps off all the same.

**A Chief's new bots start with the Chief's apps.** A bot a Chief of Staff creates (`create_bot`, or a team setup) starts with a
copy of the Chief's own connected apps, actions, read or write levels and MCP servers at that moment, never more, and the
workspace's default access level. A bot a person creates has no limits.

**A phone** shows a bot's limits and doesn't change its exact list. Connecting an app that needs a key is done on the computer.

## Sending on your behalf

A mail, a message, a post, a meeting with other people in it: a call that reaches someone asks first in Auto and Supervised. A mail shows as a
draft the person can edit, a message shows its text. On Auto the second AI decides: it lets a send through when one of the person's
Never ask rules covers it or when they gave the exact words and who gets them, and shows the card otherwise. On Supervised every send
shows a card. Reading and drafting never ask. A purchase needs its own confirmation in Auto and Supervised. At Full access nothing asks,
a send, a purchase and a raw API call that changes something included, with no daily limit; a Read-only bot sends nothing.
