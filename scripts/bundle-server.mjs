import { build, transform } from "esbuild";
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { builtName, FILES_ONLY_THE_SERVER_HAS, ICON_FILES, isTwoColourIcon } from "../apps/server/designs/drawing-files.ts";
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

// esbuild's keepNames wraps every function in a helper of the bundle, which a page that is sent only the guard's text lacks.
const pageGuardPlugin = {
  name: "page-guard",
  setup(build) {
    build.onLoad({ filter: /[\\/]app-frame[\\/]rtc-guard\.ts$/ }, async ({ path }) => {
      const { rtcGuardMain } = await import(pathToFileURL(path).href);
      const guard = await transform(rtcGuardMain.toString(), { minify: true });
      const sent = "rtcGuardMain.toString()", source = readFileSync(path, "utf8");
      if (!source.includes(sent)) throw new Error(`${path} no longer sends ${sent} to the page`);
      return { contents: source.replace(sent, () => JSON.stringify(guard.code)), loader: "ts" };
    });
  },
};

// ws is CommonJS and requires Node's own modules, which an ESM bundle reaches
// only through a require of its own (esbuild otherwise throws "Dynamic require
// of "events" is not supported" when it loads).
const NODE_REQUIRE = {
  js: 'import { createRequire as __takoCreateRequire } from "node:module";\nconst require = __takoCreateRequire(import.meta.url);',
};

// Every file run as its own process.
const ENTRY_POINTS = [
  "index.ts",
  "message-search.worker.ts",
  // the `tako` command
  "tako.ts",
  "workspace-backup.worker.ts",
  "pdf-text.worker.ts",
  "office-text.worker.ts",
  "designs/block.worker.ts",
  "designs/picture.worker.ts",
  "computers/code-mode/script.worker.ts",
  "proxy-paths.ts",
  // the hook helper Claude Code runs at PostToolUse/PreCompact/SessionStart/Stop
  "hooks/tako-hook.ts",
  "hooks/own-hook.ts",
  "secret-run.ts",
  "tako-cli.ts",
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
  // background jobs (apps/server/jobs): the notify helper and the Telegram watcher run as programs of their own
  "jobs/tako-notify.ts",
  "jobs/telegram-watch.ts",
  // started by the person's browser, for the bots' own tabs in it
  "browser/open-browser/relay.ts",
  "app-actions/runner.ts",
];

// With splitting, esbuild runs shared code before a program's own first imports and reorders files that import each
// other. Node lets the app runner read no file but its own.
const ONE_FILE_EACH = ["index.ts", "tako.ts", "workspace-backup.worker.ts", "app-actions/runner.ts"];

/** The values of the env names packages/shared/native-connectors.json lists, the ones this build's environment has. */
function nativeClients() {
  const { connectors } = JSON.parse(readFileSync(join(root, "packages", "shared", "native-connectors.json"), "utf8"));
  const names = connectors.flatMap((one) => [one.clientIdEnv, one.clientSecretEnv].filter(Boolean));
  return Object.fromEntries(names.flatMap((name) => process.env[name] ? [[name, process.env[name]]] : []));
}

const bundling = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  // Function names stay in stack traces. Node prints a whole source line with an uncaught error, so no line may be long.
  minifyWhitespace: true,
  minifySyntax: true,
  minifyIdentifiers: true,
  keepNames: true,
  lineLimit: 500,
  allowOverwrite: true,
  logLevel: "info",
  plugins: [yamlEsmPlugin, unicodeTablePlugin, pageGuardPlugin, serverLocalePlugin],
  external: ["./seal/deps.bundle.mjs"],
  banner: NODE_REQUIRE,
  // Tako's own OAuth clients (packages/shared/native-connectors.json), from the release environment
  define: { TAKO_BUILD_DEVICE_CLIENTS: JSON.stringify(JSON.stringify(nativeClients())) },
};

const inServer = (entry) => ({ in: join(server, entry), out: entry.replace(/\.ts$/, "") });
const sharing = ENTRY_POINTS.filter((entry) => !ONE_FILE_EACH.includes(entry)).map(inServer);
const outdir = join(root, "dist-server");
await build({ ...bundling, outdir, entryPoints: ONE_FILE_EACH.map(inServer) });
await build({ ...bundling, outdir, entryPoints: [...sharing, { in: join(root, "scripts", "mcp-server.ts"), out: "mcp-server" }], splitting: true });

// The packaged desktop and the container launcher run this bootstrap to turn on Node's compile cache.
// Copied, not bundled: esbuild would inline index.js into it.
copyFileSync(join(root, "scripts", "desktop-server-entry.mjs"), join(root, "dist-server", "desktop-entry.mjs"));

// The talking-style guides (apps/server/talking-style.ts) are read from prompts/talking-style beside the bundle.
mkdirSync(join(root, "dist-server", "prompts", "talking-style"), { recursive: true });
for (const style of ["casual", "warm", "native"]) copyFileSync(join(server, "prompts", "talking-style", `${style}.md`), join(root, "dist-server", "prompts", "talking-style", `${style}.md`));

const withoutTwoColourIcons = (set) => ({ ...set, icons: Object.fromEntries(Object.entries(set.icons).filter(([name]) => !isTwoColourIcon(name))) });

async function pack(target, data) {
  const params = { [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS, [constants.BROTLI_PARAM_SIZE_HINT]: data.length };
  writeFileSync(`${target}.br`, await promisify(brotliCompress)(data, { params }));
}
const packing = [];

const modelCatalog = join(root, "dist-server", "model-catalog");
mkdirSync(modelCatalog, { recursive: true });
packing.push(pack(join(modelCatalog, "models-dev.snapshot.json"), readFileSync(join(server, "model-catalog", "models-dev.snapshot.json"))));
copyFileSync(join(root, "third_party", "models-dev", "LICENSE"), join(modelCatalog, "LICENSE"));

const pdfAssets = join(root, "dist-server", "pdf-assets");
mkdirSync(pdfAssets, { recursive: true });
for (const path of ["cmaps", "standard_fonts", "LICENSE"]) cpSync(join(root, "node_modules", "pdfjs-dist", path), join(pdfAssets, path), { recursive: true });

const appCatalog = join(root, "dist-server", "app-actions", "catalog");
mkdirSync(appCatalog, { recursive: true });
for (const file of ["apps.json", "actions.json", "events.json"]) packing.push(pack(join(appCatalog, file), readFileSync(join(server, "app-actions", "catalog", file))));
copyFileSync(join(root, "third_party", "activepieces", "LICENSE"), join(appCatalog, "LICENSE"));

const extension = join("browser", "open-browser", "extension");
cpSync(join(server, extension), join(root, "dist-server", extension), { recursive: true });

const designs = join(root, "dist-server", "designs");
for (const folder of ["assets", "licenses"]) mkdirSync(join(designs, folder), { recursive: true });
const iconFiles = new Set(Object.values(ICON_FILES));
for (const file of FILES_ONLY_THE_SERVER_HAS) {
  const source = join(root, "node_modules", file), target = join(designs, "assets", builtName(file));
  if (iconFiles.has(file)) packing.push(pack(target, Buffer.from(JSON.stringify(withoutTwoColourIcons(JSON.parse(readFileSync(source, "utf8")))))));
  else copyFileSync(source, target);
}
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

await Promise.all(packing);
