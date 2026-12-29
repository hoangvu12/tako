declare global {
const __APP_VERSION__: string;

  type VoiceInputProvider = import("../../../desktop/voice-catalog.mjs").VoiceProvider;
  interface VoiceInputSessionOptions {
    provider: VoiceInputProvider;
    /** A BCP 47 tag; unset lets the service detect the language. */
    language?: string;
    model?: string;
    realtime?: boolean;
    baseUrl?: string;
    whisperCpp?: { binary: string; model: string };
    vocabulary?: string[];
  }
  interface VoiceInputBridge {
    keys: {
      /** Which services have a key saved on this computer. Never the keys. */
      status(): Promise<Partial<Record<VoiceInputProvider, boolean>>>;
      set(provider: VoiceInputProvider, key: string): Promise<void>;
      clear(provider: VoiceInputProvider): Promise<void>;
    };
    /** Rejects when the service is not set up. */
    start(options: VoiceInputSessionOptions): Promise<{ id: string }>;
    /** 16 kHz mono 16-bit little-endian PCM. */
    audio(id: string, pcm: ArrayBuffer): void;
    finish(id: string): Promise<void>;
    stop(id: string): Promise<void>;
    /** `text` is everything heard in the session so far. */
    onTranscript(cb: (event: { id: string; text: string; partial: boolean }) => void): () => void;
    onEnd(cb: (event: { id: string; code: number; reason?: string; message?: string }) => void): () => void;
    findWhisperCpp(): Promise<{ binaries: string[]; models: string[] }>;
    /** Never keys. */
    prefs?: { read(): Promise<string | null>; write(raw: string): Promise<void> };
  }

  type DesktopCapabilities = {
    host: {
      platform: "darwin" | "linux" | "win32" | "other";
      homeDir?: string;
      label: string;
      session: "x11" | "wayland" | "headless" | "unknown";
      packaged: boolean;
    };
    windowChrome: "mac-inset" | "win-caption" | "native";
    /** This page is another computer's server, shown in this app. */
    remote?: boolean;
    dictation: {
      available: boolean;
      engine: "apple-speech" | "windows-speech" | "fish-audio" | "none";
      onDevice: boolean;
      reasonCode?: string;
    };
  };

  interface DesktopRoutineWake {
    keepAwake: boolean;
    hold: boolean;
    /** keep awake while plugged in, whenever a routine is enabled here */
    pluggedIn?: boolean;
    /** "due" | "running" | "plugged-in" while held; "off" | "battery" | "idle" | "stopped" otherwise */
    reason: string;
    at: number | null;
    onBattery: boolean;
    /** when this computer last went to sleep, in this app run, with a routine enabled here and keep awake while plugged in off */
    sleptAt?: number | null;
  }

  interface Window {
    takoDesktop?: {
      platform: NodeJS.Platform;
      /** `ownPage` is false on a server added in the Server menu, whose page carries that server's version. */
      app?: { version: string; ownPage: boolean };
      vaultCopy?: {
        /** `here` is null on a page that is not one of the person's own places. */
        places(): Promise<{ here: string | null; places: Array<{ key: string; kind: string; label: string }> }>;
        bots(dest: string): Promise<Array<{ id: string; name: string }>>;
        /** Each copied item keeps those of its bots that are at `dest`, plus `bots` there. Values never reach the page. */
        run(items: {
          dest: string;
          logins?: string[];
          secrets?: string[];
          secretLabels?: string[];
          onePassword?: boolean;
          bots?: "all" | string[];
        }): Promise<{ kept: Array<{ kind: string; label: string }>; failed: Array<{ kind: string; label: string; error: string }> }>;
      };
      /** Deletes everything this person has with Tako. */
      startFresh?: {
        available(): Promise<boolean>;
        preview(): Promise<import("../../../desktop/start-fresh.mjs").StartFreshView>;
        run(typed: string): Promise<import("../../../desktop/start-fresh.mjs").StartFreshView>;
        retry(): Promise<import("../../../desktop/start-fresh.mjs").StartFreshView>;
        finish(): Promise<import("../../../desktop/start-fresh.mjs").StartFreshView>;
        onChanged(cb: (view: import("../../../desktop/start-fresh.mjs").StartFreshView) => void): () => void;
      };
      /** On this computer's page while the chosen server isn't answering. */
      reconnect?: import("../../../desktop/workspace-reconnect.mjs").ReconnectBridge;
      /** On this computer's page and on a place the person chose: a downloaded update waiting for a restart. */
      appUpdate?: import("../../../desktop/app-update.mjs").AppUpdateBridge;
      desktopNotifications?: import("../../../desktop/desktop-notifications.mjs").DesktopNotificationsBridge;
      /** On this computer's own page only. */
      desktopProfile?: { systemName(): Promise<string | null>; loginName?(): Promise<string | null> };
      desktopLanguage?: import("../../../desktop/desktop-prefs.mjs").DesktopLanguageBridge;
      /** On this computer's page only. */
      rail?: import("../../../desktop/chrome-rail.mjs").ChromeRailBridge;
      workspaces?: {
        state: () => Promise<{ local: boolean; name: string; origin?: string; color?: string }>;
        /** Resolves when the menu closes. */
        menu: (options?: { from?: "howto" }) => Promise<void>;
        /** Empty on another server's page, and with fewer than two places. */
        places?: () => Promise<import("../../../desktop/cloud-rail.mjs").RailState>;
        /** On a server's page only from the person's click. */
        open?: (id: string) => Promise<unknown>;
        /** ＋'s fixed choices: a server's pairing link (`link`: the one pasted on the
         * sheet; without it, the clipboard's), or type its address. Resolves false when the person cancels Connect. */
        add?: (choice: "link" | "address", link?: string) => Promise<unknown>;
        look?: () => Promise<import("../../../desktop/place-look.mjs").PlaceLook | null>;
        /** On a server's page only from the person's click; null for no colour. */
        color?: (swatch: import("../../../desktop/place-look.mjs").PlaceSwatch | null) => Promise<{ outcome: import("../../../desktop/place-look.mjs").PlaceColorOutcome; look: import("../../../desktop/place-look.mjs").PlaceLook | null }>;
        /** A server listed with `forget`, once the person said yes. */
        remove?: (id: string) => Promise<{ outcome: import("../lib/places").PlaceRemoveOutcome }>;
        onChanged?: (callback: () => void) => () => void;
        /** Main's word that a switch to another place began (true) or ended without a new page (false). */
        onSwitching?: (callback: (on: boolean) => void) => () => void;
        handLook?: (look: import("../lib/mascot-loading").HandedLook) => void;
        /** Once, while it is fresh. */
        takeLook?: () => import("../lib/mascot-loading").HandedLook | null;
        arrived?: () => boolean;
      };
      /** Present on this app's own page only; a remote server's page sees a reduced bridge. */
      environments?: {
        onOpenSettings?: (callback: (computerId?: string | null) => void) => () => void;
      };
      confirm(message: string): Promise<boolean>;
      /** Touch ID, Windows Hello or polkit, else an in-app confirm; true only when the person passed.
       * `reason` completes "Tako wants to …". */
      requireUserPresence?(reason: string): Promise<boolean>;
      getCapabilities(): Promise<DesktopCapabilities>;
      /** Absent on remote server pages. */
      routines?: {
        wakeState(): Promise<DesktopRoutineWake>;
        keepAwake(enabled: boolean): Promise<DesktopRoutineWake>;
        /** On AC power only. */
        keepAwakePluggedIn(enabled: boolean): Promise<DesktopRoutineWake>;
      };
      /** While held, the reload and menu shortcuts go to the page. */
      holdKeys?(held: boolean): void;
      /** Without `endpointMs` the person ends dictation; with it, silence does. */
      speechStart(options?: { endpointMs?: number; locale?: string; vocabulary?: string[] }): Promise<void>;
      /** Null where it cannot tell. */
      spellingKnows?(word: string): boolean | null;
      speechStop(): Promise<void>;
      speechFinish?(): Promise<void>;
      ambient?: import("../ambient/types").AmbientAppBridge;
      /** Only in the Windows app. */
      point?: import("../../../desktop/point/point-shortcut.mjs").PointBridge;
      desktopBots?: import("../ambient/types").DesktopBotsBridge;
      /** On this computer's page only. */
      elsewhere?: import("../lib/bots-elsewhere").ElsewhereBridge;
      /** On this computer's page only. */
      talkShortcut?: import("../../../desktop/talk-shortcut.mjs").TalkShortcutBridge;
      /** A call holds the microphone, so the talk shortcut waits. */
      callActive?(active: boolean): Promise<void>;
      onSpeechTranscript(
        cb: (line: { partial?: boolean; text?: string; error?: string }) => void,
      ): () => void;
      onSpeechEnd(cb: (info: { code: number | null; reason?: string; message?: string }) => void): () => void;
      /** From 0 to 1, while the native helper listens. */
      onSpeechLevel?(cb: (level: number) => void): () => void;
      /** On this computer's page and on a place the person chose. Keys stay in this computer's credential store; the page sends audio and hears words. */
      voiceInput?: VoiceInputBridge;
      /** "" when the drag carried no file on disk. */
      getPathForFile?(file: File): string;
      /** `mic`: granted, denied, restricted, not-determined or unknown, and unsupported anywhere but macOS. Screen status is absent because macOS 15 and later caches it per process, so it is wrong for the whole session after a grant. `pageMic`: whether this app lets the asking page use the microphone. */
      permStatus(): Promise<{ mic: string; pageMic?: "allowed" | "refused" }>;
      /** Triggers the macOS microphone prompt; resolves true when granted. */
      permRequestMic(): Promise<boolean>;
      permOpenSettings(pane: "mic" | "speech"): Promise<void>;
      relaunch?(): Promise<boolean>;
      /** This computer's own page only: hands the local server the desktop key again; false while the server is not ready. */
      ownerResync?(): Promise<boolean>;
      /** False when no terminal could be launched; the clipboard still has the command. */
      openInstallTerminal?(command: string): Promise<boolean>;
      /** False on failure. */
      copyText?(text: string): Promise<boolean>;
      openExternal?(url: string): Promise<boolean>;
      /** A provider's browser sign-in that returns to localhost on a remote workspace: this computer listens on that
       * port, hands back the callback, then answers the browser. */
      authRelay?: {
        open(port: number, path: string): Promise<boolean>;
        next(port: number): Promise<string | null>;
        done(port: number, result: { ok: boolean; location?: string | null }): Promise<unknown>;
        close(port: number): Promise<unknown>;
      };
      focusWindow?(): Promise<boolean>;
      applySkin?(skin: string): Promise<boolean>;
      /** For the caption buttons that the page draws on Windows; macOS and Linux keep their own. */
      windowControls?: {
        minimize(): Promise<boolean>;
        toggleMaximize(): Promise<boolean>;
        close(): Promise<boolean>;
        state(): Promise<{ maximized: boolean }>;
        onMaximizedChanged(cb: (maximized: boolean) => void): () => void;
      };
      onPackageInstall?(cb: (url: string) => void): () => void;
      /** A tako://thread/… or tako://bot/… link opened from outside the app. */
      onChatLink?(cb: (link: string) => void): () => void;
      /** Every server's page in the window receives it. */
      onOpenAppSettings?(cb: () => void): () => void;
      /** `take` is true once, while the window is in front, after an error the desktop app went on from. */
      unexpectedError?: { take(): Promise<boolean>; onHappened(cb: () => void): () => void };
      setUnreadCount?(count: number): void;
      desktopViewer?: {
        open(url: string, title: string, contextId: string): Promise<boolean>;
        /** Only when the window belongs to this bot. */
        close(contextId: string): Promise<boolean>;
        currentState(): Promise<{ open: boolean; contextId: string | null }>;
        onState(cb: (state: { open: boolean; contextId: string | null }) => void): () => void;
      };
      /** Null when the person cancels. */
      pickFolder?(current?: string): Promise<string | null>;
      /** Writes the redacted logs and the scrubbed debug trail to one user-chosen file;
       * resolves the path, or null when cancelled. */
      exportDiagnostics?(): Promise<string | null>;
      /** Events are redacted again in the main process. */
      trail?: {
        write(events: Array<{ ev: string; ts?: string } & Record<string, unknown>>): void;
      };
      /** Desktop only: opens HTML this page already showed in the default browser, from a temp copy main writes. */
      openHtmlInBrowser?(source: string, name: string): Promise<unknown>;
      /** Points this computer's file manager at a file a bot linked outside
       * its workspace, without opening or reading it. Local app only. */
      revealInFolder?(filePath: string): Promise<"shown" | "missing" | "invalid">;
      openLogsFolder?(): Promise<{ folder: string; opened: boolean; error?: string }>;
      /** `available` is false in a build that cannot add a login item. */
      openAtLogin?: {
        state(): Promise<{ available: boolean; on: boolean }>;
        set(on: boolean): Promise<{ available: boolean; on: boolean }>;
        onChanged?(cb: (state: { available: boolean; on: boolean }) => void): () => void;
      };
      /** `available` is false anywhere but an AppImage. */
      appMenuEntry?: { state(): Promise<{ available: boolean; on: boolean }>; set(on: boolean): Promise<{ available: boolean; on: boolean }> };
    };
  }
}

export {};
