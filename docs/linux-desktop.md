# Ubuntu Desktop

dusk bot has an Ubuntu 24.04 LTS x86_64 desktop beta. The Electron package embeds the harness server, so
installed builds do not require Node, pnpm, Swift, or a terminal at runtime. For giving a bot the same kind
of Linux desktop on your own server instead of this machine, see [byo-vps.md](byo-vps.md).

## What works

- The native Electron window and embedded dusk bot server on GNOME Xorg and GNOME Wayland.
- Local Claude, Codex, Grok, Gemini, and other configured agent CLIs.
- Chat, streaming turns, approvals, bot-to-bot communication, and local data storage.
- [Connected apps](connected-apps.md) and cloud desktops.
- External documentation and OAuth links in the default browser.

Bots can't control this computer's own desktop yet, on Xorg or on Wayland: only the Windows app can show and stop a bot
there so far ([computer use](computer-use-integration.md)). They run commands and work with files here, use their
built-in browser, and can have a Linux desktop of their own in Docker or on your server. Native on-device dictation and
ARM64 are not available; follow the progress in [issue #29](https://github.com/DuskBotAI/duskbot/issues/29).

## Download packages

Choose one Ubuntu 24.04 x86_64 package from the latest release:

- [Debian package (`DuskBot-amd64.deb`)](https://github.com/DuskBotAI/duskbot/releases/latest/download/DuskBot-amd64.deb) — recommended; APT installs its desktop dependencies and configures the bundled bot browser's sandbox.
- [Portable AppImage (`DuskBot.AppImage`)](https://github.com/DuskBotAI/duskbot/releases/latest/download/DuskBot.AppImage) — does not install system files.
- [SHA-256 checksums](https://github.com/DuskBotAI/duskbot/releases/latest/download/SHA256SUMS-ubuntu-x64.txt)

Versioned packages and previous releases remain available on the
[releases page](https://github.com/DuskBotAI/duskbot/releases).

## Build packages

Requirements for building from source:

- Ubuntu 24.04 LTS x86_64
- Node.js 24 or newer
- pnpm 10.33.0 (Corepack can install the version declared by the project)

```sh
git clone https://github.com/DuskBotAI/duskbot.git
cd duskbot
corepack enable
pnpm install --frozen-lockfile
pnpm package:linux
```

The build creates:

- `release/DuskBot-<version>-amd64.deb`
- `release/DuskBot-<version>-x86_64.AppImage`

The AppImage uses a static runtime and does not require the legacy `libfuse2` package.

## Install and run

Install a downloaded Debian package with APT so its desktop dependencies are resolved:

```sh
sudo apt install ./DuskBot-amd64.deb
```

Then open **dusk bot** from the GNOME application launcher. To remove it:

```sh
sudo apt remove duskbot
```

The portable AppImage does not install system files:

```sh
chmod +x release/DuskBot-*-x86_64.AppImage
./release/DuskBot-*-x86_64.AppImage
```

For a downloaded release AppImage, use `DuskBot.AppImage` in place of the versioned path above.

### Arch Linux and EndeavourOS (AppImage)

Arch-based distributions are not an official target, but the release AppImage runs there. A minimal Arch
install lacks the FUSE helper and some desktop libraries the AppImage needs, so install them first:

```sh
sudo pacman -S --needed fuse3 gtk3 nss alsa-lib libcups mesa
chmod +x DuskBot.AppImage
./DuskBot.AppImage
```

A full desktop install (for example EndeavourOS with KDE or GNOME) usually has all of these already, and
`--needed` skips the ones that are present. This was checked with the v0.1.138 AppImage on a current Arch
Linux image (fuse3 3.18, gtk3 3.24, mesa 26.2): the app opens to the welcome screen.

### Bundled bot browser on Ubuntu 24.04

The desktop packages include the browser engine and browser runtime; no separate browser download is needed.
Use the **`.deb` package** for browser-ready installation on Ubuntu 24.04. Its installer secures the browser's
package-owned files and loads an AppArmor rule for that exact executable. The browser sandbox stays enabled,
and the machine-wide user-namespace restriction is unchanged. Upgrades refresh the same rule; uninstalling
the package removes it. Enabling a bot's browser and approving its actions remain explicit choices.

An AppImage is portable and cannot install privileged system policy. On hosts restricting unprivileged
user namespaces, its bundled browser can still report `No usable sandbox`. Install the `.deb` instead;
do not add `--no-sandbox`, disable AppArmor globally, or allowlist arbitrary executables under your home
directory. See [Chromium's explanation of the Ubuntu restriction](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md).

Application data remains local in `~/.duskbot`. Electron browser data and window state use the normal XDG
configuration directory (`~/.config/duskbot` unless the environment overrides it).

## Develop the desktop shell

Development mode uses three processes. Keep each command running in its own terminal:

```sh
pnpm dev:server
pnpm dev
pnpm dev:desktop
```

For a package-shaped build without creating `.deb` or AppImage artifacts:

```sh
pnpm package:linux:dir
./release/linux-unpacked/duskbot
```

## Agent CLI discovery

Applications launched from GNOME do not inherit the same interactive shell `PATH` as a terminal. dusk bot
keeps the inherited path and adds existing common locations such as:

- `~/.local/bin`
- `~/.claude/local`
- `~/.volta/bin`
- `~/.bun/bin`
- `~/.asdf/shims`
- `~/.deno/bin`
- `~/.nvm/versions/node/*/bin`
- `/usr/local/bin`

It also probes the login shell in the background. If a CLI still is not detected, set an explicit additional
path before launching the app from a terminal and verify it there:

```sh
DUSK_EXTRA_PATH=/your/custom/bin ./release/DuskBot-*-x86_64.AppImage
```

Restart dusk bot after installing or signing in to a CLI.

## Xorg and Wayland

The shell, chat, cloud computers and connected apps work in both GNOME session types.

## Graphics

With the NVIDIA driver loaded the app renders in software, to avoid the reproduced NVIDIA/libGLES GPU-process failure
that could leave an invisible focused app window receiving input. Other GPUs keep hardware acceleration, because software
rendering costs about a CPU core while the window animates. Set `DUSK_LINUX_GPU=off` to force software rendering or
`DUSK_LINUX_GPU=on` to force the GPU.

## Validate a package change

```sh
pnpm typecheck
pnpm test
pnpm check:electron
pnpm package:linux
node scripts/verify-linux-package.mjs
pnpm smoke:linux-package
```

The verifier checks `.deb` metadata, desktop identity, SquashFS/DEB directory modes, and that every artifact carries the
same app. The local smoke launches the unpacked app and AppImage without `--no-sandbox`; CI first reproduces a `0.1.7`
in-place DEB upgrade and then runs the same smoke against `/opt/dusk-bot/duskbot`. It proves that the embedded server and
UI are usable on Xorg and simulated Wayland, that the server ends with the app, and that the app starts again after it was
killed.

## Troubleshooting

### An agent CLI is missing

Run the CLI directly in a terminal, finish its sign-in flow, then restart dusk bot. If it lives outside the
common directories above, use `DUSK_EXTRA_PATH` while testing and report the install location so it can be
considered for automatic discovery.

### A bot needs computer tools

Connect your VPS in **Settings → Computer**, or use a Local VM.

### The AppImage does not start

Confirm the executable bit and architecture:

```sh
chmod +x DuskBot-*-x86_64.AppImage
file DuskBot-*-x86_64.AppImage
```

Run it from a terminal once to collect the startup output. Do not install `libfuse2` just for this AppImage; the
package is built with the static runtime.

If it prints `No suitable fusermount binary found on the $PATH` or `Cannot mount AppImage, please check your FUSE
setup`, install the distribution's FUSE 3 package (`fuse3` on Ubuntu, Debian and Arch). If it then names a missing
`lib*.so` file, install the desktop libraries listed under
[Arch Linux and EndeavourOS](#arch-linux-and-endeavouros-appimage), or your distribution's packages for them.
