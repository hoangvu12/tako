<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="build/icon-1024.png"><img src="docs/readme/logo-light.png" alt="Takodachi logo: a white tako on a plum tile" width="96"></picture>

<h1>Takodachi</h1>

<p><b>AI bots you text like friends, and they do the work.</b><br>
They use the AI plan you already pay for, and run on your own computer or server.</p>

<p><a href="https://github.com/hoangvu12/takodachi/releases"><b>Download</b></a> for Windows, Mac, Linux and Android</p>

</div>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/app-dark.webp"><img src="docs/readme/app-light.webp" alt="The app: bots in the sidebar, one bot's chat with a three-day Lisbon plan, and the trip's costs open on the right" width="100%"></picture>

## What it does

Make a bot, tell it its job in plain words, and chat with it. It remembers how you like things and asks before anything risky. Bots, chats and files stay on your computer or your own server. There is no account to make.

| Asks before risky steps | Watch and control your other PCs |
| --- | --- |
| ![A bot asks which newsletter subject line to send](docs/readme/shots/chat-quill.webp) | ![A chat with a bot, and another PC's screen live beside it](docs/readme/shots/bot-screen.webp) |
| **Runs on a schedule** | **Shows its work** |
| ![A bot's routines: an inbox sweep every two hours](docs/readme/shots/panel-routines.webp) | ![A bot compares prices and hands over the spreadsheet, open beside the chat](docs/readme/shots/work.webp) |

Bots also:

- **Use the AI you have.** ChatGPT, Claude, Grok, Antigravity, Cursor, GitHub Copilot, an API key or a local model. Each bot can use a different one.
- **Remember you.** You can read and edit everything a bot remembers.
- **Use your apps.** GitHub, Notion, Linear and more, or any MCP server.
- **Keep secrets.** Save a login once. A bot can sign in with it but never sees it.

## Install

Get the newest build from the [releases page](https://github.com/hoangvu12/takodachi/releases).

- **Windows 10 or 11.** Run `Takodachi-<version>-setup.exe`. If Windows says it protected your PC, click **More info**, then **Run anyway**.
- **Android.** Install the `.apk`, then scan the QR code the desktop app shows.
- **Linux server.** Bots on a server keep working while your PC is off. With Node 24 or newer, run:

  ```sh
  npm install --global --prefix "$HOME/.local" ./duskbot-*.tgz
  tako serve
  tako pair    # prints a code to link your desktop app
  ```

- **Mac with Apple silicon.** Open `Takodachi-<version>-arm64.dmg` and drag Takodachi to Applications. Apple has not checked this build, so macOS stops it the first time: open it once, click **Done**, then go to **System Settings → Privacy & Security**, click **Open Anyway** next to Takodachi, and confirm.
- **Linux desktop (x64).** On Ubuntu or Debian, install the `.deb`:

  ```sh
  sudo apt install ./Takodachi-*-amd64.deb
  ```

  Or run the AppImage without installing. It needs FUSE 3; if it says no `fusermount` was found, run `sudo apt install fuse3`.

  ```sh
  chmod +x Takodachi-*-x86_64.AppImage
  ./Takodachi-*-x86_64.AppImage
  ```

## About this fork

Takodachi is a personal, noncommercial fork of [dusk bot](https://github.com/DuskBotAI/duskbot). It is not the official app, and the dusk bot team does not support it.

It has no account and no hosted services. Long jobs run in threads you can open and watch. A new build comes out every night. On Windows and with the Linux AppImage, the app updates itself. On a Mac or with the `.deb`, it tells you a new build is out and you install it by hand.

The name and mascot are a fan tribute to Ninomae Ina'nis's takodachi. This project is not affiliated with her or with COVER Corp.

## License and credits

Source available under [PolyForm Noncommercial 1.0.0](LICENSE), for personal and other noncommercial use only.

> Required Notice: Copyright 2026 dusk bot. Commercial use requires a separate license: https://dusk.bot/license

Built on [dusk bot](https://github.com/DuskBotAI/duskbot), which started from [OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache 2.0). Notices for bundled projects are in [`third_party/`](third_party). The tako's drawing and moves are fitted to fan animations of the takodachi, most of them by chrone_co. Every artist is credited in [`third_party/openmausbot/NOTICE`](third_party/openmausbot/NOTICE).
