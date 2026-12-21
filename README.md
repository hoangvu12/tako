<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="build/icon-1024.png"><img src="docs/readme/logo-light.png" alt="Takodachi logo: a white tako on a plum tile" width="96"></picture>

<h1>Takodachi</h1>

<p><b>A team of bots that does real work for you.</b><br>
They run on the AI plan you already pay for, on your own computer or server.</p>

<p><a href="https://github.com/hoangvu12/takodachi/releases"><b>Download</b></a> for Windows, Android and Linux servers</p>

</div>

> **Forked from [DuskBotAI/duskbot](https://github.com/DuskBotAI/duskbot).** Takodachi is a personal, noncommercial fork. It is not the official dusk bot, and the dusk bot team does not support it. The name and mascot are a fan tribute to Ninomae Ina'nis's takodachi. This project is not affiliated with her or with COVER Corp.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/app-dark.webp"><img src="docs/readme/app-light.webp" alt="The app: four bots in the sidebar, and one bot's chat with a three-day Lisbon plan in a table" width="100%"></picture>

## What it is

Takodachi is a desktop app where your AI helpers live as contacts. Make a bot, give it a job in plain words, and text it like you would a friend. It does the work on a computer of its own, keeps notes on how you like things done, and asks you before anything risky.

Bots, chats and files stay on your machine, or on a server you choose. There is no account to make.

![A bot answers a question about mug prices: its steps (a web search, a page and a command), a price table and the CSV it saved](docs/readme/shots/work.webp)

## What bots can do

| Ask before the risky step | Work on a computer of their own |
| --- | --- |
| ![A bot drafts a newsletter and asks which subject line to send, with three choices](docs/readme/shots/chat-quill.webp) | ![A bot's own desktop with a browser open on a real shop page](docs/readme/shots/bot-screen.webp) |
| Questions and risky steps reach you as a card you answer in one tap. You pick how much each bot may do alone. | Each bot has a browser and a desktop. Watch it live, or take the mouse for a sign-in and hand it back. |

| Run on a schedule | Work together |
| --- | --- |
| ![A bot's routines: an inbox sweep every two hours and a trigger on new support email](docs/readme/shots/panel-routines.webp) | ![A room where four bots each report in](docs/readme/shots/chat-room.webp) |
| Ask once and it becomes a routine: every weekday at 8, every two hours, or when an app event arrives. | Put bots in a room and they hand work to each other. You step in when one needs a yes. |

**Use the AI you already have.** Sign in once to ChatGPT, Claude, Grok, Antigravity, Cursor or GitHub Copilot, use an API key, or run a local model. Each bot can use a different one.

![Settings, Models: ChatGPT, Claude, Grok, Antigravity, Cursor, GitHub Copilot, OpenRouter and a local model](docs/readme/shots/connect-ai.webp)

Bots also:

- **Remember you.** Each bot keeps notes on how you like things. You can read and edit every note.
- **Use your apps.** Connect GitHub, Notion, Linear and others, or any MCP server.
- **Keep secrets.** Save a login once. A bot signs in with it but never sees it.

## How this fork differs from dusk bot

- **No account and no hosted services.** Nothing in the app needs a dusk bot sign-in or dusk bot's servers.
- **Its own name and look.** The Takodachi name and logo, and a tako avatar for every bot.
- **Long jobs you can watch.** A long job runs as a task in its own thread, nested under the chat that started it. Open it, watch it work, or stop it.
- **Long chats keep their history.** A chat stays word for word until it no longer fits. Then the oldest part is folded into a summary once, and recent messages stay as they were. Long command output is saved to a file the bot can reopen, not cut off.
- **Quieter rooms.** In a room, bots answer briefly and only when they have something to add.
- **Built every night.** The app updates itself from this repo's releases.

## Install

Every build is on the [releases page](https://github.com/hoangvu12/takodachi/releases). Take the newest one.

**Windows 10 or 11, 64-bit.** Run `Takodachi-<version>-setup.exe`. The builds are unsigned, so Windows may say it protected your PC: click **More info**, then **Run anyway**. A portable `.zip` is there too. For a few releases you will also see a `DuskBot-<version>-setup.exe`: it is the same installer under its old name, kept so older installs can update.

**Android.** Install the `.apk` from the same release, then scan the QR code the desktop app shows.

**Linux server.** Put bots on a server and they keep working while your PC is off. With Node 24 or newer, download the `duskbot-<version>.tgz` file (it installs the `tako` command), then:

```sh
npm install --global --prefix "$HOME/.local" ./duskbot-*.tgz
tako serve
tako pair    # prints a one-time code to link your desktop app
```

The command is `tako`, and data lives in `~/.duskbot`.

**Mac and Linux desktop.** There are no builds. Run from source.

## Run from source

You need Node 24 or newer, pnpm 10, and one AI tool signed in, such as [Claude Code](https://claude.com/claude-code) or [Codex](https://github.com/openai/codex).

```sh
git clone https://github.com/hoangvu12/takodachi.git
cd takodachi
pnpm install
pnpm dev:app
```

## License and credits

Source available under [PolyForm Noncommercial 1.0.0](LICENSE), for personal and other noncommercial use only.

> Required Notice: Copyright 2026 dusk bot. Commercial use requires a separate license: https://dusk.bot/license

Takodachi is built on [dusk bot](https://github.com/DuskBotAI/duskbot), which started as a fork of [OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache 2.0). Notices for these and other bundled projects are in [`third_party/`](third_party).

The tako's standing drawing and moves are fitted to fan animations of the takodachi, most of them by chrone_co. Every artist, and what each is credited for, is listed in [`third_party/openmausbot/NOTICE`](third_party/openmausbot/NOTICE).

How the nightly builds are made: [`.github/nightly/README.md`](.github/nightly/README.md).
