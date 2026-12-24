import { action, answers, each, no, person, tool } from "./answers.ts";

export const DESKTOP_ANSWERS = answers(
  [action("desktop.open-workspace"), ["workspaces.open", "elsewhere.open", "environments.switch"]],
  [action("desktop.add-workspace"), ["workspaces.add", "environments.addFromLink"]],
  [no("made a second environment from a page the app no longer shows"), ["environments.create"]],
  [action("desktop.recolor-workspace"), ["workspaces.recolor"]],
  [action("desktop.set-point-shortcut"), ["point.setShortcut"]],
  [action("desktop.phone-access-on"), ["companion.start"]],
  [action("desktop.phone-access-off"), ["companion.stop"]],
  [action("desktop.set-phone-rights"), ["companion.browserControl", "companion.cloudDesktop"]],
  [action("desktop.remove-phone"), ["companion.revoke"]],
  [action("desktop.set-phone-keep-awake"), ["companion.keepAwake"]],
  [person({ place: "updates" }, "the Mac asks the person itself before an app moves to Applications"), ["appUpdate.move"]],
  [person({ place: "import-backup" }, "it ends a restore, which the person confirms"), ["relaunch"]],
  [person({ place: "remote" }, "a code read on the other computer"), ["remoteClient.pair"]],
  [person({ place: "remote" }, "the page then belongs to the other computer, whose bots can't reach this app"), ["remoteClient.disconnect"]],
  [person({ spot: "places-page" }, "it shows only while this computer has no bots to ask"), ["elsewhere.stay"]],
  [person({ place: "save-logs" }, "a report for support, which the person reads before they send it"), ["exportDiagnostics", "openLogsFolder"]],
  [person({ place: "voice" }, "voice settings are the person's to choose"), ["voiceInput.keys.clear", "voiceInput.prefs.write"]],
  [no("a developer tool; the installed app has no button for it"), ["startFresh.finish", "startFresh.retry", "startFresh.run"]],
  [action("desktop.set-workspace-color"), ["workspaces.color"]],
  [action("desktop.remove-workspace"), ["workspaces.remove", "environments.forget"]],
  [action("desktop.set-island-and-dock"), ["ambient.set"]],
  [action("desktop.set-keep-awake"), ["routines.keepAwake", "routines.keepAwakePluggedIn"]],
  [action("desktop.set-talk-shortcut"), ["talkShortcut.set"]],
  [action("desktop.set-open-at-login"), ["openAtLogin.set"]],
  [action("desktop.set-app-menu-entry"), ["appMenuEntry.set"]],
  [action("desktop.app-update.download"), ["appUpdate.download"]],
  [action("desktop.app-update.restart"), ["appUpdate.restart"]],
  [action("bot.set-approval-mode"), ["approvals.setMode"]],
  [action("engine.install"), ["openInstallTerminal"]],
  [tool("app_settings"), ["applySkin", "desktopLanguage.set"]],
  [tool("run_command"), ["saveFile", "revealInFolder", "openHtmlInBrowser"]],
  [person({ place: "texting" }, "the code has to be scanned with the phone"), ["companion.pairing"]],
  [person({ place: "voice" }, "a key the person types"), ["voiceInput.keys.set"]],
  [person({ place: "connections" }, "a key the person types"), ["setCredential"]],
  [person({ place: "copy-vault" }, "it hands over every login in the Vault"), ["vaultCopy.run"]],
  [person({ spot: "message-box" }, "it needs the person's voice or their pointer"), each(`
    point.start
    speechFinish
    speechStart
    speechStop
    voiceInput.audio
    voiceInput.finish
    voiceInput.start
    voiceInput.stop`)],
  [person({ place: "voice" }, "the computer asks the person itself"), ["permRequestMic"]],
  [person({ place: "computer" }, "the computer asks the person itself"), ["permOpenSettings"]],
  [person({ spot: "server-not-answering" }, "no bot answers while the server is away"), ["reconnect.open", "reconnect.remove", "reconnect.retry"]],
  [person({ spot: "computer-live-desktop" }, "live screen control is the person's"), each(`
    desktopViewer.close
    desktopViewer.open
    desktopWorkspace.close
    desktopWorkspace.open
    desktopWorkspace.setInteractive`)],
  [no("reads or listens; it changes nothing"), each(`
    ambient.prefs
    ambient.wanted
    appMenuEntry.state
    appUpdate.state
    companion.refreshTailscale
    companion.state
    computerSharing.state
    desktopLanguage.choice
    desktopNotices.state
    desktopNotifications.asks
    desktopProfile.loginName
    desktopProfile.systemName
    desktopViewer.currentState
    elsewhere.counts
    elsewhere.state
    environments.state
    getCapabilities
    getPathForFile
    openAtLogin.state
    permStatus
    point.shortcut
    rail.drawsFrame
    rail.state
    reconnect.state
    remoteClient.state
    routines.wakeState
    spellingKnows
    startFresh.available
    startFresh.preview
    talkShortcut.state
    vaultCopy.bots
    vaultCopy.places
    voiceInput.findWhisperCpp
    voiceInput.keys.status
    voiceInput.prefs.read
    windowControls.state
    workspaces.places
    workspaces.state`)],
  [no("the page and the desktop app keeping each other up to date, with no button for it"), each(`
    ambient.publish
    appUpdate.seen
    callActive
    desktopBots.busy
    desktopNotices.seen
    desktopNotifications.presence
    desktopNotifications.show
    desktopNotifications.withdraw
    desktopWorkspace.layout
    holdKeys
    ownerResync
    setUnreadCount
    trail.write
    workspaces.arrived
    workspaces.handLook
    workspaces.look
    workspaces.takeLook`)],
  [no("only what the person sees or copies on their own screen"), each(`
    appUpdate.open
    copyText
    focusWindow
    openExternal
    windowControls.close
    windowControls.minimize
    windowControls.resizeWidthBy
    windowControls.toggleMaximize
    workspaces.menu`)],
  [no("a system window that asks the person something for another button, which has its own answer"), ["confirm", "environments.pickDir", "pickFolder", "requireUserPresence"]],
  [no("the window a sign-in opens; the sign-in has its own Action"), ["authRelay.close", "authRelay.done", "authRelay.next", "authRelay.open"]],
  [no("kept so that a page from an older version doesn't break; it does nothing"), each(`
    androidDevice.frame
    androidDevice.input
    androidDevice.status
    computerSharing.activity
    computerSharing.chooseFolder
    computerSharing.revoke
    computerSharing.save
    desktopNotices.shown
    rail.expand
    rail.setHidden
    workspaces.line
    workspaces.makeHome`)],
);

export const SHELL_ANSWERS = answers(
  [action("desktop.open-workspace"), each(`
    environments.cjs: \`workspace-\${entry.id}\`
    environments.cjs: workspace-local
    menu.mjs: This computer
    menu.mjs: \`\${e.name} · \${whereItLives(e)}\``)],
  [action("desktop.remove-workspace"), ["environments.cjs: workspace-forget", 'menu.mjs: active ? `Forget “${active.name}”` : "Forget server"']],
  [action("desktop.add-workspace"), ["environments.cjs: workspace-connect", "menu.mjs: Add server from copied pairing link…", "menu.mjs: Connect to a server…"]],
  [person({ place: "save-logs" }, "a report for support, which the person reads before they send it"), ["menu.mjs: Save logs…"]],
  [person({ spot: "zoom-keys" }, "how large the person sees the app"), ["menu.mjs: resetZoom", "menu.mjs: zoomIn", "menu.mjs: zoomOut"]],
  [person({ spot: "dock" }, "the person's own layout"), ["ambient.order"]],
  [action("desktop.set-open-at-login"), ["menu.mjs: open-at-login"]],
  [action("desktop.app-update.download"), ["update-notice.mjs: item without a name 1"]],
  [action("bot.interrupt"), ["ambient.act stop", "menu.mjs: stop-all-bots", "menu.mjs: stop-bot"]],
  [action("updates.changelog"), ["menu.mjs: What's new"]],
  [person({ spot: "message-box" }, "a message in the person's name is theirs to write"), ["ambient.act reply", "point.send"]],
  [no("carries what a button of the island or dock does; each kind has its own line"), ["ambient.act"]],
  [person({ spot: "approval-card" }, "Allow, Deny and an answer are the person's"), ["ambient.act allow", "ambient.act answer", "ambient.act deny"]],
  [tool("create_bot"), ["ambient.act new-bot"]],
  [person({ spot: "server-not-answering" }, "no bot answers while the server is away"), ["startupScreen.close", "startupScreen.quit", "startupScreen.retry"]],
  [person({ spot: "device-screens" }, "only the person may let someone watch or control this screen"), ["screens.send answer", "screens.send control", "screens.send stop"]],
  [person({ spot: "message-box" }, "the person points at something on their own screen"), each(`
    point.act
    point.bot
    point.carry
    point.pointAgain
    point.put
    point.reach`)],
  [no("only what the person sees, types or copies on their own screen"), each(`
    ambient.open
    main.mjs: Copy Link
    main.mjs: copy
    main.mjs: cut
    main.mjs: pasteAndMatchStyle
    main.mjs: redo
    main.mjs: selectAll
    main.mjs: suggestion
    main.mjs: undo
    menu.mjs: Settings…
    menu.mjs: about
    menu.mjs: close
    menu.mjs: editMenu
    menu.mjs: fileMenu
    menu.mjs: forceReload
    menu.mjs: hide
    menu.mjs: hideOthers
    menu.mjs: quit
    menu.mjs: reload
    menu.mjs: toggleDevTools
    menu.mjs: togglefullscreen
    menu.mjs: unhide
    menu.mjs: windowMenu
    paste-menu-item.mjs: item without a name 1
    paste-menu-item.mjs: paste
    point.close
    point.openChat
    point.openLink
    reload-keys.mjs: keys pressed in a window
    system-tray.mjs: Open Tako
    system-tray.mjs: Quit Tako
    system-tray.mjs: Tray
    talk.dismiss
    talk.open`)],
  [no("the small windows telling the desktop app how they are drawn and where the pointer is"), each(`
    ambient.pointer
    ambient.ready
    ambient.seen
    ambient.settled
    ambient.typing
    ambient.viewing
    point.gone
    point.held
    point.keepSize
    point.placeDrawn
    point.pointer
    point.ready
    scene.send area
    scene.send click
    scene.send leave
    scene.send move
    scene.send ready
    screens.send answered
    screens.send ended
    screens.send failed
    screens.send finished
    screens.send listening
    screens.send size`)],
  [no("watches the keys for a button that has its own answer"), each(`
    desktop-bots.mjs: keys pressed in a window
    last-input.mjs: keys pressed in a window
    point/main.mjs: keys pressed in a window
    point/main.mjs: shortcut POINT_KEYS
    shortcut.mjs: globalShortcut.register
    talk-shortcut.mjs: shortcut TALK_KEYS`)],
  [no("a link that opens a place in the app; it changes nothing"), ["link duskbot://apps", "link duskbot://bot", "link duskbot://thread"]],
  [action("team.import-file"), ["link duskbot://install"]],
);

export const LIVE_ANSWERS = answers(
  [person({ spot: "browser-take-control" }, "live screen control is the person's"), each(`
    EventSource opened in apps/web/src/lib/browser-stream-v1.ts
    WebSocket opened in apps/web/src/lib/browser-stream-client.ts
    WebSocket taken in apps/server/routes/browser-viewers.ts
    browser stream authAnswer
    browser stream copy
    browser stream dialog
    browser stream history
    browser stream key
    browser stream mouse
    browser stream navigate
    browser stream releaseControl
    browser stream reload
    browser stream selectChoose
    browser stream tabClose
    browser stream tabNew
    browser stream tabSelect
    browser stream takeControl
    browser stream text
    browser stream wheel`)],
  [no("the browser panel telling how large it is drawn and what is under the finger"), ["browser stream frameCap", "browser stream probe", "browser stream resize"]],
  [person({ spot: "computer-live-desktop" }, "live screen control is the person's"), ["WebSocket taken in apps/server/routes/desktop-viewer.ts"]],
  [person({ spot: "device-screens" }, "only the person may watch or control another device's screen"), each(`
    RTCPeerConnection opened in apps/desktop/screens/capture.js
    RTCPeerConnection opened in apps/web/src/components/device-screen/screen-stream.ts`)],
  [person({ spot: "call-button" }, "a call needs the person's microphone"), ["RTCPeerConnection opened in apps/web/src/lib/live-call-media.ts"]],
  [person({ spot: "message-box" }, "dictation needs the person's voice"), ["WebSocket opened in apps/desktop/voice-input-main.mjs"]],
  [no("a shorter road for the browser and desktop pictures above, not a way in of its own"), each(`
    WebSocket opened in apps/web/src/lib/direct-socket.ts
    WebSocket taken in apps/desktop/desktop-companion-client.mjs
    WebSocket taken in apps/server/routes/upgrades.ts`)],
  [no("a bot's own programs reaching their browser or the network, never a person"), each(`
    WebSocket taken in apps/server/bot-box/broker.ts
    WebSocket taken in apps/server/bot-box/harness-gate.ts
    WebSocket taken in apps/server/browser/open-browser/relay.ts`)],
);
