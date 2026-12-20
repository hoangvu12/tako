export { HEADLESS_VERBS as HEADLESS_VERB_NAMES } from "./headless/args.ts";

export const HEADLESS_USAGE = `Drive a running workspace (scripts, CI, other agents):
  tako doctor                    check the server answers and an engine is ready
  tako bots | channels | models  your bots, your rooms, the engines and their models
  tako run BOT "do this"         give a bot one job and wait until it and every teammate it asked are done
  tako send BOT "text"           send one message and return at once
  tako wait BOT                  wait on work already running
  tako messages BOT              the latest messages of a conversation
  tako interrupt BOT [--tree]    press Stop (--tree: and every teammate on its job)
  tako export BOT --out DIR      write a job's transcripts, files and screens to DIR
  tako events [--job THREAD]     the server's live events as JSON lines
  tako team apply FILE           make the workspace match a team file (team export writes one)
  tako engine set claude --key-env ANTHROPIC_API_KEY   give it an engine without a screen
  tako connect URL --code CODE --out FILE              get a token for a workspace elsewhere
  tako new-bot | new-channel | set-model | edit | mcp

  Server: --url URL (or DUSK_URL), --port N (or DUSK_PORT), else this computer's.
  Token: DUSK_TOKEN or --token-file FILE. --json prints one JSON document;
  progress goes to stderr (--quiet drops it). tako help VERB for the details.`;

export const USAGE = `tako: your team of AI bots, ready in a few steps

  tako                            set up once, then open your workspace
  tako setup [--data-dir DIR]
  tako start [the same options as serve]
  tako serve [--port 8799] [--data-dir DIR] [--label NAME]
                    [--public-url https://host] [--tailscale | --domain HOST] [--no-pair]
  tako pair  [--label NAME] [--client] [--phone ios|android]
                    [--public-url https://host]
  tako push [test]
  tako sessions [revoke ID]
  tako status
  tako update [--check] [--yes] [--json] | --auto | --no-auto
  tako version [--check] [--json]   (tako --version: the number only)
  tako vps status|doctor [--port N] [--data-dir DIR] [--json]
  tako vps logs [--service server|fence] [--lines 100] [--json]
  tako service install [--domain HOST | --tailscale] [--port N] [--data-dir DIR] | uninstall
                    [--sentinel]   (the health scan below, every two minutes, instead of the server)
  tako sentinel [--data-dir DIR] [--out DIR] [--once] [--json]   (read-only health scan; see --help)
  tako browser install [--with-deps] | status | setup
  tako free-backup install [--data-dir DIR]
                    [--anthropic-key-file FILE] [--cap USD] [--memory 1G]
                  | list | users NAME add|remove EMAIL [--chat-only] | suspend NAME | resume NAME
                  | delete NAME --yes [--keep-data] | upgrade   (all take --dry-run)
                  | agent [--socket PATH] [--group USER]   (root; installed by init --operator)

setup   choose AI access and optional phone access; keep existing bots and chats
start   same as tako: use your saved settings and open the workspace
serve   starts the server without prompts and prints a pairing link + QR code
pair    mints a pairing code against a running server (--client: chat only).
        Without --phone it signs in a web browser. --phone ios|android pairs
        the Takodachi phone app instead, the only way a phone gets
        notifications; it needs an HTTPS address the phone can reach (the
        server's own or --public-url https://host) and
        says so plainly when there is none. --public-url names that address
        for this one code; the server checks it really is this server.
push    which paired phones can get notifications; "push test" sends each a
        test notification and says what the push service answered
sessions lists paired devices; "sessions revoke ID" signs one out
status  what the server says about itself
update  whether a newer Takodachi is out, what changed for the server, and
        the right way to update this install: an npm install downloads it,
        checks it against the signed release and installs it (asks first;
        --yes skips the question); Docker, the desktop app and a git
        checkout get the exact step instead. --check only looks.
        A server run by tako serve installs new versions itself while no
        bot is working; --no-auto turns that off, --auto back on.
        Exit code: 0 up to date or updated, 10 an update is available and
        was not installed, 1 the check failed
version the version and how this copy was installed (--check: as update --check)
vps     read-only Linux VPS status, host resources, managed computers and
        bounded redacted logs, including when the server is stopped.
        Run on the VPS; no sudo, service changes or credential reads.
service keep the server running across reboots: writes a systemd unit
        (Linux) or a launchd agent (macOS) for the same serve options and
        prints the commands that install it. Install the private
        package permanently first (see the end of this help).
browser install: the bots' browser engine (agent-browser, pinned) into the
        data dir, and Chrome for Testing into the user's browser cache
        (Linux ARM64: Takodachi's pinned download, into the data dir).
        --with-deps also installs
        the Linux libraries Chrome needs (run as root once). Then run
        browser install as the user running serve, from that user's home.
        status: what the current user and data directory have.
        setup (Linux, as root): the libraries, plus the AppArmor profile
        Ubuntu 23.10+ needs before Chrome may use its sandbox.
free-backup install: OpenCode's own build (pinned), the free backup AI, into
        the data dir, unless an OpenCode is already installed. Run it as the
        user running serve.
--tailscale  serve over your tailnet: Tailscale terminates HTTPS and the
             link uses this machine's MagicDNS name (needs Tailscale signed in
             and HTTPS certificates enabled for the tailnet)
--domain     serve at https://HOST on your own domain: a pinned Caddy is
             downloaded once and run alongside the server, and gets the
             certificate itself. Point the domain's DNS at this machine and
             open ports 80 and 443.

--no-open   do not open a browser window
--no-pair   skip phone setup and do not print a pairing code
--local     start locally this time, ignoring saved remote-access settings

${HEADLESS_USAGE}

Install once from the private archive your operator supplies, then type
\`tako\` (add $HOME/.local/bin to PATH if needed). Node 24+ is required.
  npm install --global --prefix "$HOME/.local" ./duskbot-private.tgz
The desktop's Add your VPS flow installs it on a server for you.
`;

/** `tako COMMAND --help`: that command's usage lines and what it does, from USAGE; the whole of it for one not there */
export function commandHelp(command: string, usage = USAGE): string {
  const lines = usage.split("\n");
  const picked: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const usageLine = line.startsWith(`  tako ${command} `) || line === `  tako ${command}`;
    const about = line.startsWith(`${command} `) && /^\S+\s{2,}|^\S+ \S/.test(line) && !line.startsWith("  ");
    if (!usageLine && !about) continue;
    if (about && picked.length && picked.at(-1) !== "") picked.push("");
    picked.push(line);
    // a usage line's continuations are indented further; a description's run until the next flush-left line
    while (i + 1 < lines.length && (usageLine ? /^ {6,}\S/.test(lines[i + 1]!) && !lines[i + 1]!.startsWith("  tako ") : /^ {2,}\S/.test(lines[i + 1]!))) picked.push(lines[++i]!);
    if (about) picked.push("");
  }
  return picked.length ? `${picked.join("\n").trimEnd()}\n\nAll commands: tako --help` : usage;
}
