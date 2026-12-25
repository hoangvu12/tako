# Bot desktop

Build the bot desktop under its own tag and select it explicitly:

```sh
IMAGE=tako-desktop:fixture deploy/bot-desktop/build.sh
TAKO_VERIFY_DESKTOP_IMAGE=tako-desktop:fixture node scripts/verify-bot-desktop-screens.mjs
TAKO_VERIFY_DESKTOP_IMAGE=tako-desktop:fixture node scripts/verify-bot-desktop-primary.mjs
TAKO_VERIFY_DESKTOP_IMAGE=tako-desktop:fixture node scripts/verify-vps-browser-close.mjs
```

Each script starts its own read-only desktop without a network, as uid 1000, with the page it works on inside it, and
removes it afterwards. No port is published, and no provider, model or real sign-in is used. The evidence folder it
prints keeps `receipt.json`, the container's log and pictures.

- **Two screens:** two bots get a screen each through the real broker and `tako-screen`, open their browser through the
  app's relay and fill in and save a form at the same time with agent-desktop. The page's server must get both texts.
  Each browser sees only its own cookie, also after a restart of its screen and after a reset; an old lease can't stop
  the screen's new owner.
- **First screen:** cookies stay across Docker stop and start, also for a browser the relay reopened, and the desktop
  wakes without opening Chromium.
- **Closing the browser:** `closeVpsBrowser` closes only the desktop's own Chromium and keeps its cookies.
