import { describe, expect, it } from "vite-plus/test";

import {
  checkSentinelInstall, launchdPlist, sentinelCommand, sentinelLaunchdPlist, sentinelServicePlan, sentinelSystemdService, sentinelSystemdTimer,
  sentinelUnitCommand, serviceCommand, servicePlan, shippedSentinelCli, systemdUnit, unstableInstallWarning, type ServiceSpec,
} from "./service-unit.ts";

const spec: ServiceSpec = {
  node: "/usr/bin/node",
  script: "/usr/lib/node_modules/tako/cli.js",
  serveArgs: ["--port", "8799", "--data-dir", "/home/milo/.tako", "--domain", "milo.example.com", "--no-pair"],
  dataDir: "/home/milo/.tako",
  user: "milo",
  home: "/home/milo",
  bindsLowPorts: true,
  label: "agentada",
};

describe("service units", () => {
  it("runs the same serve command, with strip-types only for a checkout", () => {
    expect(serviceCommand(spec)).toEqual(["/usr/bin/node", "/usr/lib/node_modules/tako/cli.js", "serve", ...spec.serveArgs]);
    expect(serviceCommand({ ...spec, script: "/srv/Tako/server/tako.ts" })[1]).toBe("--experimental-strip-types");
  });

  it("renders a systemd unit that restarts, runs as the user, and grants low ports only for --domain", () => {
    const unit = systemdUnit(spec);
    expect(unit).toContain("Description=Tako (agentada)");
    expect(unit).toContain("User=milo");
    expect(unit).toContain('Environment="TAKO_DATA_DIR=/home/milo/.tako"');
    expect(unit).toContain("ExecStart=/usr/bin/node /usr/lib/node_modules/tako/cli.js serve --port 8799 --data-dir /home/milo/.tako --domain milo.example.com --no-pair");
    expect(unit).toContain("Restart=always");
    expect(unit).toContain("AmbientCapabilities=CAP_NET_BIND_SERVICE");
    expect(unit).toContain("WantedBy=multi-user.target");
    const local = systemdUnit({ ...spec, bindsLowPorts: false, serveArgs: ["--port", "8799", "--data-dir", "/home/milo/.tako"] });
    expect(local).not.toContain("CAP_NET_BIND_SERVICE");
    expect(systemdUnit({ ...spec, dataDir: "/home/milo/My Data", serveArgs: ["--data-dir", "/home/milo/My Data"] })).toContain('ExecStart=/usr/bin/node /usr/lib/node_modules/tako/cli.js serve --data-dir "/home/milo/My Data"');
  });

  it("gives the service its whole home and data folder when their path has a space", () => {
    const unit = systemdUnit({ ...spec, home: "/home/my milo", dataDir: "/home/my milo/.tako" });
    expect(unit).toContain('Environment="HOME=/home/my milo"\n');
    expect(unit).toContain('Environment="TAKO_DATA_DIR=/home/my milo/.tako"\n');
  });

  it("renders a launchd agent that keeps the server alive and logs under the data dir", () => {
    const plist = launchdPlist({ ...spec, home: "/Users/milo", dataDir: "/Users/milo/.tako" });
    expect(plist).toContain("<string>io.github.hoangvu12.tako.serve</string>");
    expect(plist).toContain("<string>/usr/bin/node</string>");
    expect(plist).toContain("<string>serve</string>");
    expect(plist).toContain("<string>milo.example.com</string>");
    expect(plist).toContain("<key>KeepAlive</key>");
    expect(plist).toContain("/Users/milo/.tako/logs/service.log");
    expect(launchdPlist({ ...spec, serveArgs: ["--label", "a & b <c>"] })).toContain("<string>a &amp; b &lt;c&gt;</string>");
  });

  it("refuses to point a service at an npx cache, and knows where each platform's file goes", () => {
    expect(unstableInstallWarning("/home/milo/.npm/_npx/abc123/node_modules/tako/cli.js")).toMatch(/npm install --global --prefix "\$HOME\/\.local" \.\/tako-private\.tgz/);
    expect(unstableInstallWarning("/usr/lib/node_modules/tako/cli.js")).toBeNull();
    const linux = servicePlan("linux", "/home/milo/.tako");
    expect(linux?.installed).toBe("/etc/systemd/system/tako.service");
    expect(linux?.activate.join("\n")).toContain("systemctl enable --now tako");
    const mac = servicePlan("darwin", "/Users/milo/.tako", "/Users/milo");
    expect(mac?.installed).toBe("/Users/milo/Library/LaunchAgents/io.github.hoangvu12.tako.serve.plist");
    expect(mac?.activate.join("\n")).toContain("launchctl bootstrap gui/$(id -u)");
    expect(servicePlan("win32", "C:\\x")).toBeNull();
  });

  it("prints commands that keep a folder with a space in one piece", () => {
    expect(servicePlan("linux", "/home/my milo/.tako")?.activate[0]).toBe("sudo install -m 644 '/home/my milo/.tako/tako.service' /etc/systemd/system/tako.service");
    const plist = "io.github.hoangvu12.tako.serve.plist", installed = `'/Users/my milo/Library/LaunchAgents/${plist}'`;
    const mac = servicePlan("darwin", "/Users/my milo/.tako", "/Users/my milo");
    expect(mac?.activate).toEqual([`mkdir -p '/Users/my milo/Library/LaunchAgents' && cp '/Users/my milo/.tako/${plist}' ${installed}`, `launchctl bootstrap gui/$(id -u) ${installed}`]);
    expect(mac?.deactivate[1]).toBe(`rm ${installed}`);
  });

  it("renders Sentinel as a launchd agent on an interval, under its own label, logging outside the data dir", () => {
    const out = "/Users/milo/Library/Application Support/tako-sentinel";
    const sentinel = { node: "/usr/bin/node", script: "/usr/lib/node_modules/tako/cli.js", dataDir: "/Users/milo/.tako", home: "/Users/milo", out };
    expect(sentinelCommand(sentinel)).toEqual(["/usr/bin/node", "/usr/lib/node_modules/tako/cli.js", "sentinel", "--once", "--data-dir", "/Users/milo/.tako", "--out", out]);
    expect(sentinelCommand({ ...sentinel, script: "/srv/Tako/server/tako.ts" })[1]).toBe("--experimental-strip-types");
    const plist = sentinelLaunchdPlist(sentinel);
    expect(plist).toContain("<string>io.github.hoangvu12.tako.sentinel</string>");
    expect(plist).toContain("<key>StartInterval</key>\n\t<integer>120</integer>");
    expect(plist).toContain("<string>sentinel</string>");
    expect(plist).not.toContain("KeepAlive");
    expect(plist).toContain(`<string>${out}/sentinel.log</string>`);
    expect(plist).not.toContain(".tako/logs");
    const mac = sentinelServicePlan("darwin", out, "/Users/milo");
    expect(mac?.files).toEqual([{ name: "io.github.hoangvu12.tako.sentinel.plist", installed: "/Users/milo/Library/LaunchAgents/io.github.hoangvu12.tako.sentinel.plist" }]);
    // a path with a space is one argument in the printed commands
    expect(mac?.activate[0]).toBe("mkdir -p /Users/milo/Library/LaunchAgents && cp '/Users/milo/Library/Application Support/tako-sentinel/io.github.hoangvu12.tako.sentinel.plist' /Users/milo/Library/LaunchAgents/io.github.hoangvu12.tako.sentinel.plist");
    expect(mac?.deactivate[0]).toBe("launchctl bootout gui/$(id -u)/io.github.hoangvu12.tako.sentinel");
  });

  it("renders Sentinel as a systemd user timer, with no root", () => {
    const sentinel = { node: "/usr/bin/node", script: "/usr/lib/node_modules/tako/cli.js", dataDir: "/home/milo/My Data", home: "/home/milo", out: "/home/milo/.local/state/tako-sentinel" };
    const unit = sentinelSystemdService(sentinel);
    expect(unit).toContain("Type=oneshot");
    expect(unit).toContain('ExecStart=/usr/bin/node /usr/lib/node_modules/tako/cli.js sentinel --once --data-dir "/home/milo/My Data" --out /home/milo/.local/state/tako-sentinel');
    expect(unit).not.toContain("User=");
    expect(sentinelSystemdTimer()).toContain("OnUnitActiveSec=120s");
    expect(sentinelSystemdTimer()).toContain("WantedBy=timers.target");
    const linux = sentinelServicePlan("linux", sentinel.out, "/home/milo");
    expect(linux?.files.map((file) => file.installed)).toEqual(["/home/milo/.config/systemd/user/tako-sentinel.service", "/home/milo/.config/systemd/user/tako-sentinel.timer"]);
    expect(linux?.activate[0]).toContain("cp /home/milo/.local/state/tako-sentinel/tako-sentinel.service");
    expect(linux?.activate.join("\n")).toContain("systemctl --user enable --now tako-sentinel.timer");
    expect(linux?.activate.join("\n")).not.toContain("sudo");
    expect(sentinelServicePlan("win32", "C:\\x")).toBeNull();
  });

  it("finds the CLI the installed desktop app ships, and runs it as Node", () => {
    const app = "/Applications/Tako.app/Contents";
    const present = new Set([`${app}/MacOS/Tako`, `${app}/Resources/server/tako.js`]);
    expect(shippedSentinelCli("darwin", "/Users/milo", (path) => present.has(path))).toEqual({ node: `${app}/MacOS/Tako`, script: `${app}/Resources/server/tako.js` });
    const user = "/Users/milo/Applications/Tako.app/Contents";
    expect(shippedSentinelCli("darwin", "/Users/milo", (path) => path.startsWith(user))?.script).toBe(`${user}/Resources/server/tako.js`);
    expect(shippedSentinelCli("linux", "/home/milo", (path) => path.startsWith("/opt/tako/"))).toEqual({ node: "/opt/tako/tako", script: "/opt/tako/resources/server/tako.js" });
    // an app with its script missing, or one released before Sentinel, is no CLI for it
    expect(shippedSentinelCli("darwin", "/Users/milo", (path) => path.endsWith("MacOS/Tako"))).toBeNull();
    expect(shippedSentinelCli("darwin", "/Users/milo", (path) => present.has(path), () => false)).toBeNull();
    expect(shippedSentinelCli("win32", "C:\\Users\\milo", () => true)).toBeNull();

    const spec = { node: `${app}/MacOS/Tako`, script: `${app}/Resources/server/tako.js`, dataDir: "/Users/milo/.tako", home: "/Users/milo", out: "/tmp/s", electronRunAsNode: true };
    expect(sentinelLaunchdPlist(spec)).toContain("<key>ELECTRON_RUN_AS_NODE</key>\n\t\t<string>1</string>");
    expect(sentinelSystemdService(spec)).toContain("Environment=ELECTRON_RUN_AS_NODE=1");
    expect(sentinelLaunchdPlist({ ...spec, electronRunAsNode: false })).not.toContain("ELECTRON_RUN_AS_NODE");
  });

  it("keeps every path one quoted value in the systemd unit, and refuses one no unit can hold", () => {
    const spec = { node: "/usr/bin/node", script: "/srv/tako/cli.js", dataDir: "/home/milo/100% $HOME\\", home: "/home/my milo", out: "/home/my milo/.local/state/tako-sentinel" };
    const unit = sentinelSystemdService(spec);
    expect(unit).toContain('Environment="HOME=/home/my milo"');
    // % is no specifier, $ no variable, and the trailing backslash no continuation
    expect(unit).toContain('"/home/milo/100%% $$HOME\\\\"');
    expect(sentinelUnitCommand(unit)).toEqual({ node: "/usr/bin/node", script: "/srv/tako/cli.js" });
    expect(sentinelUnitCommand(sentinelSystemdService({ ...spec, script: "/srv/100% $x/cli.js" }))?.script).toBe("/srv/100% $x/cli.js");
    for (const bad of ["/home/milo\n[Service]\nExecStartPre=/bin/true", "/home/milo\r", "/home/\0tako"]) {
      expect(() => sentinelSystemdService({ ...spec, home: bad })).toThrow(/line break or NUL/);
      expect(() => sentinelLaunchdPlist({ ...spec, dataDir: bad })).toThrow(/line break or NUL/);
    }
  });

  it("reads back what an installed unit runs, and calls it stale when either path is gone", () => {
    const spec = { node: "/opt/node & co/bin/node", script: "/srv/tako/cli.js", dataDir: "/home/milo/My Data", home: "/home/milo", out: "/home/milo/.local/state/tako-sentinel" };
    expect(sentinelUnitCommand(sentinelLaunchdPlist(spec))).toEqual({ node: "/opt/node & co/bin/node", script: "/srv/tako/cli.js" });
    expect(sentinelUnitCommand(sentinelSystemdService(spec))).toEqual({ node: "/opt/node & co/bin/node", script: "/srv/tako/cli.js" });
    expect(sentinelUnitCommand("[Service]\nType=oneshot\n")).toBeNull();

    const unit = "/home/milo/.config/systemd/user/tako-sentinel.service";
    const timer = "/home/milo/.config/systemd/user/tako-sentinel.timer";
    const files = new Map([[unit, sentinelSystemdService(spec)]]);
    const fs = (present: string[]) => ({ exists: (path: string) => files.has(path) || present.includes(path), read: (path: string) => files.get(path)! });
    expect(checkSentinelInstall("linux", "/home/milo", fs([spec.node, spec.script, timer]))).toMatchObject({ status: "ok", unit });
    expect(checkSentinelInstall("linux", "/home/milo", fs([spec.node, timer]))).toMatchObject({ status: "stale", missing: ["/srv/tako/cli.js"] });
    // the service without its timer never runs
    expect(checkSentinelInstall("linux", "/home/milo", fs([spec.node, spec.script]))).toMatchObject({ status: "stale", missing: [timer] });
    expect(checkSentinelInstall("darwin", "/Users/milo", fs([]))).toEqual({ status: "not_installed", unit: "/Users/milo/Library/LaunchAgents/io.github.hoangvu12.tako.sentinel.plist" });
    files.set(unit, "garbage");
    expect(checkSentinelInstall("linux", "/home/milo", fs([]))).toEqual({ status: "unreadable", unit });
    expect(checkSentinelInstall("win32", "C:\\Users\\milo", fs([]))).toEqual({ status: "unsupported" });
  });
});
