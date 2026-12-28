# Taking control of a bot's computer

Run the focused checks in disposable homes:

```sh
pnpm exec vp test run apps/web/src/components/organisms/computers/ComputerPanel.takeover.test.ts apps/web/src/components/organisms/computers/computer-takeover.dom.test.ts apps/web/src/components/organisms/computers/LiveDesktop.test.ts apps/web/src/lib/desktop-connection.test.ts apps/web/src/components/organisms/computers/ComputerPanel.lazy.test.ts
pnpm exec vp test run apps/server/computer-take-control.e2e.test.ts apps/server/vps-computer.test.ts apps/server/routes/desktop-viewer.test.ts
pnpm exec vp test run apps/server/computer-control.test.ts -t "silent"
```

The panel checks mount the real `ComputerPanel` with its real control requests;
only the live desktop itself is a stand-in. They prove:

- A ready VPS is watched through one live, view-only noVNC connection.
  Watching sends no control request and does not poll screenshots. Pointer,
  keyboard and clipboard input remain disabled in the viewer.
- Opening a stopped desktop waits for an explicit wake click inside its frame.
  The original grey mascot remains visible until its live preview arrives.
  Wake stays inline without taking control. Clicking the awake preview opens
  the original fullscreen viewer read-only; only its Take control button enables input.
- **Take control** stays disabled until the first decoded frame, then acquires this view's control lease and enables input on the
  existing connection. **Full screen** expands that same desktop without
  reconnecting or acquiring control. Nothing opens in another window or tab.
- **Stop** in the original viewer, or **Hand control back** in the advanced view, releases the computer at once and disables input on
  the same connection, so watching resumes without another handshake.
- Closing the panel, leaving its Computer view, opening another conversation or
  closing the page gives back the hold this view took, with a keepalive request,
  and never a hold another device has.
- While this view holds the computer it sends a heartbeat (`check` with its
  lease) every 20 seconds. A hold not heard from for 65 seconds (a force-quit or
  crashed app, a lost phone) is handed back within the next 5 seconds, and the
  bot's waiting computer call returns as it does after Hand back.
- A hand-back from elsewhere returns the viewer to view-only mode once it has
  lasted a second and a half; an out-of-order event does not end control.
- A desktop that never comes up gives the computer back. Watching
  falls back to bounded screenshot polling when the live viewer cannot connect.
- Handing back a VPS keeps the watched tunnel alive. Closing the viewer releases
  its connection; remote tunnels expire through the existing reconnect grace.
- Selected computer activity opens the right panel without taking control, including
  an already-awake desktop found by one status read after reload or selection.
  Closing it manually suppresses reopening during the same wake cycle.
- Cancelled or replaced connections cannot publish late state or leave a
  WebSocket running. A new target gets its own first-connection failure check.


The server checks use isolated desktop transports and temporary homes. They
cover control leases, authenticated viewer access, target changes and bounded
connection setup. VPS desktops retain their process caps and
existing operator resource settings.
