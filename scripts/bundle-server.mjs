// Bundles each harness-server entry point into a self-contained ESM file: the
// packaged app ships no node_modules. Entry points keep their exact relative
// paths under dist-server, where the server locates each proxy by path.
import { build } from "esbuild";
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { builtName, DRAWING_FILES } from "../apps/server/designs/drawing-files.ts";
import { serverLocalePlugin } from "./server-locale-plugin.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const server = join(root, "apps", "server");

// yaml's Node export is CommonJS with dynamic requires that cannot run once
// inlined into ESM; its browser export is the same parser without them.
const yamlEsmPlugin = {
  name: "yaml-esm",
  setup(build) {
    build.onResolve({ filter: /^yaml$/ }, () => ({
      path: join(root, "node_modules", "yaml", "browser", "index.js"),
    }));
  },
};

// unicode-properties, which fontkit uses, reads its table from a file beside
// itself in Node; the one for browsers is the same table inside a module.
const unicodeTablePlugin = {
  name: "unicode-table",
  setup(build) {
    build.onResolve({ filter: /^#binary-trie$/ }, ({ resolveDir }) => ({ path: join(resolveDir, "binaryTrie.browser.js") }));
  },
};

// ws is CommonJS and requires Node's own modules, which an ESM bundle reaches
// only through a require of its own (esbuild otherwise throws "Dynamic require
// of "events" is not supported" when it loads).
const NODE_REQUIRE = {
  js: 'import { createRequire as __duskCreateRequire } from "node:module";\nconst require = __duskCreateRequire(import.meta.url);',
};

// Every file run as its own process.
const ENTRY_POINTS = [
  "index.ts",
  "message-search.worker.ts",
  // the `tako` command
  "duskbot.ts",
  "pair-cli.ts",
  "workspace-backup.worker.ts",
  "pdf-text.worker.ts",
  "office-text.worker.ts",
  "designs/block.worker.ts",
  "designs/picture.worker.ts",
  "computers/code-mode/script.worker.ts",
  // the container image's entry point
  "server-launcher.ts",
  "proxy-paths.ts",
  "local-computer.ts",
  "local-computer-proxy.ts",
  // the hook helper Claude Code runs at PostToolUse/PreCompact/SessionStart/Stop
  "hooks/dusk-hook.ts",
  "hooks/own-hook.ts",
  "secret-run.ts",
  "tako-cli.ts",
  "container-mcp.ts",
  "vps-container-mcp.ts",
  "e2b-ssh-bridge.ts",
  "mcp-gate.ts",
  "dry-run-mcp.ts",
  "host-shell-mcp.ts",
  "mcp-remote-proxy.ts",
  "harness-mcp-proxy.ts",
  "drivers/agents-proxy.ts",
  "drivers/dweb-proxy.ts",
  // the built-in voice's ONNX Runtime, apart from the harness
  "local-voice/voice-worker.ts",
  // the bot box (apps/server/bot-box): the in-box bridge, the probe the self-check runs inside a box, and the check by hand
  "bot-box/box-bridge.ts",
  "bot-box/box-probe.ts",
  "bot-box/box-check.ts",
  // background jobs (apps/server/jobs): the notify helper and the Telegram watcher run as programs of their own
  "jobs/dusk-notify.ts",
  "jobs/telegram-watch.ts",
  "app-actions/runner.ts",
  // started by the person's browser, for the bots' own tabs in it
  "browser/open-browser/relay.ts",
];

/** The values of the env names packages/shared/native-connectors.json lists, the ones this build's environment has. */
function nativeClients() {
  const { connectors } = JSON.parse(readFileSync(join(root, "packages", "shared", "native-connectors.json"), "utf8"));
  const names = connectors.flatMap((one) => [one.clientIdEnv, one.clientSecretEnv].filter(Boolean));
  return Object.fromEntries(names.flatMap((name) => process.env[name] ? [[name, process.env[name]]] : []));
}

await build({
  entryPoints: ENTRY_POINTS.map((entry) => join(server, entry)),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outbase: server,
  outdir: join(root, "dist-server"),
  // Function names stay in stack traces. Node prints a whole source line with an uncaught error, so no line may be long.
  minifyWhitespace: true,
  minifySyntax: true,
  lineLimit: 500,
  allowOverwrite: true,
  logLevel: "info",
  plugins: [yamlEsmPlugin, unicodeTablePlugin, serverLocalePlugin],
  external: ["./seal/deps.bundle.mjs"],
  banner: NODE_REQUIRE,
  // every entry reads the old env names first, whichever process starts it
  inject: [join(root, "apps", "desktop", "legacy-names.mjs")],
  // dusk bot's own OAuth clients (packages/shared/native-connectors.json), from the release environment
  define: { DUSK_BUILD_DEVICE_CLIENTS: JSON.stringify(JSON.stringify(nativeClients())) },
});

// External MCP clients launch this as an independent stdio process, so release
// users need no repository, TypeScript, pnpm or node_modules.
await build({
  entryPoints: [join(root, "scripts", "mcp-server.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outfile: join(root, "dist-server", "mcp-server.js"),
  allowOverwrite: true,
  logLevel: "info",
  plugins: [serverLocalePlugin],
});

// The packaged desktop and the container launcher run this bootstrap to turn on Node's compile cache.
// Copied, not bundled: esbuild would inline index.js into it.
copyFileSync(join(root, "scripts", "desktop-server-entry.mjs"), join(root, "dist-server", "desktop-entry.mjs"));

// The talking-style guides (apps/server/talking-style.ts) are read from prompts/talking-style beside the bundle.
mkdirSync(join(root, "dist-server", "prompts", "talking-style"), { recursive: true });
for (const style of ["casual", "warm", "native"]) copyFileSync(join(server, "prompts", "talking-style", `${style}.md`), join(root, "dist-server", "prompts", "talking-style", `${style}.md`));

// The model catalog snapshot (apps/server/model-catalog/catalog.ts) is read from
// disk, not inlined: 1.5 MB of JSON has no place in index.js. The bundle looks
// for it under model-catalog/ beside itself. Its MIT notice is inside the file.
const catalogSnapshot = join(root, "dist-server", "model-catalog", "models-dev.snapshot.json");
mkdirSync(dirname(catalogSnapshot), { recursive: true });
copyFileSync(join(server, "model-catalog", "models-dev.snapshot.json"), catalogSnapshot);

const pdfAssets = join(root, "dist-server", "pdf-assets");
mkdirSync(pdfAssets, { recursive: true });
for (const path of ["cmaps", "standard_fonts", "LICENSE"]) cpSync(join(root, "node_modules", "pdfjs-dist", path), join(pdfAssets, path), { recursive: true });

const appCatalog = join(root, "dist-server", "app-actions", "catalog");
mkdirSync(appCatalog, { recursive: true });
for (const file of ["apps.json", "actions.json"]) copyFileSync(join(server, "app-actions", "catalog", file), join(appCatalog, file));
copyFileSync(join(root, "third_party", "activepieces", "LICENSE"), join(appCatalog, "LICENSE"));

const extension = join("browser", "open-browser", "extension");
cpSync(join(server, extension), join(root, "dist-server", extension), { recursive: true });

const designs = join(root, "dist-server", "designs");
for (const folder of ["assets", "licenses"]) mkdirSync(join(designs, folder), { recursive: true });
for (const file of DRAWING_FILES) copyFileSync(join(root, "node_modules", file), join(designs, "assets", builtName(file)));
for (const name of ["canvaskit", "taffy", "design-fonts", "design-icons", "image-encoders", "fontkit"]) copyFileSync(join(root, "third_party", name, "LICENSES.txt"), join(designs, "licenses", `${name}.txt`));

// Pi loads this through its own jiti and supplies TypeBox. Inline our local
// policy module so the extension also works without the source checkout;
// keep the Pi-owned dependency external and retain the .ts loading contract.
const piMcpExtSrc = join(server, "drivers", "pi-mcp-extension.ts");
const piMcpExtDest = join(root, "dist-server", "drivers", "pi-mcp-extension.ts");
mkdirSync(dirname(piMcpExtDest), { recursive: true });
await build({ entryPoints: [piMcpExtSrc], outfile: piMcpExtDest, bundle: true,
  platform: "node", target: "node24", format: "esm", external: ["typebox"], });

// Desktop resources live outside app.asar, so its package.json cannot mark
// these .js bundles as ESM. Do not inherit a user's CommonJS package scope.
// The version rides along: an image ships dist-server without the root
// package.json, and the server reports this one (apps/server/environment.ts).
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
writeFileSync(join(root, "dist-server", "package.json"), `${JSON.stringify({ type: "module", version })}\n`);
