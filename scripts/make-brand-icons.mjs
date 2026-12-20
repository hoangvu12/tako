import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

import { bmp24, FONT_FILES } from "../build/art/pixel-scene.mjs";
import { INK, logoTako, logoTile, markPath, PLUM, svg } from "../build/logo.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

const png = (source, size) => new Resvg(source, { fitTo: { mode: "width", value: size } }).render().asPng();

function write(path, bytes) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, bytes);
  console.log(path);
}

// apple's macOS icon grid: the artwork is an 824 px rounded square centred in 1024
const mac = (small) => svg(1024, 1024, `<title>Takodachi</title>${logoTile({ size: 824, x: 100, y: 100, radius: 185, small })}`);
const MAC = mac(false);
const macPng = (size) => png(mac(size <= 32), size);
const FULL = svg(1024, 1024, logoTile());
const FAVICON = svg(32, 32, `<title>Takodachi</title>${logoTile({ size: 32, radius: 4, small: true })}`);

write("build/icon.svg", `${MAC}\n`);
write("build/icon-1024.png", png(MAC, 1024));
write("apps/desktop/resources/app-icon.png", png(MAC, 1024));

for (const base of [16, 32, 64, 128, 256, 512]) {
  write(`build/icon.iconset/icon_${base}x${base}.png`, macPng(base));
  write(`build/icon.iconset/icon_${base}x${base}@2x.png`, macPng(base * 2));
}

// icns: a magic and a length, then each png under the four-letter type macOS reads that size from
function icns(images) {
  const blocks = images.flatMap(({ type, data }) => {
    const head = Buffer.alloc(8);
    head.write(type, "latin1");
    head.writeUInt32BE(data.length + 8, 4);
    return [head, data];
  });
  const head = Buffer.alloc(8);
  head.write("icns", "latin1");
  head.writeUInt32BE(8 + blocks.reduce((sum, block) => sum + block.length, 0), 4);
  return Buffer.concat([head, ...blocks]);
}
write("build/icon.icns", icns([["icp4", 16], ["icp5", 32], ["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024]].map(([type, size]) => ({ type, data: macPng(size) }))));

// an Icon Composer document (macOS 26+): the system masks the full-bleed layers into its own squircle and draws the dark,
// tinted and clear appearances from them; build/icon.icns stays as the icon on older macOS and on the dmg volume
write("build/icon.icon/Assets/tako.svg", `${svg(1024, 1024, `<path fill="${INK}" d="${logoTako({ unit: 8 })}"/>`)}\n`);
const group = (name, images, shadow) => ({
  layers: [{ glass: false, "image-name-specializations": images, name }],
  name,
  shadow: { kind: shadow, opacity: 0.5 },
  specular: false,
  translucency: { enabled: false, value: 0.5 },
});
const srgb = (hex) => `srgb:${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5)).join(",")},1.00000`;
write("build/icon.icon/icon.json", `${JSON.stringify({
  fill: { solid: srgb(PLUM) },
  groups: [group("Tako", [{ value: "tako.svg" }], "neutral")],
  "supported-platforms": { squares: ["macOS"] },
}, null, 2)}\n`);

// png-in-ico: a 6 byte header, a 16 byte entry per image, then the pngs; 256 is written as 0
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head[at] = size >= 256 ? 0 : size;
    head[at + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}
write("build/icon.ico", ico([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, data: macPng(size) }))));

// a macOS template image: only its alpha is read, the system paints it to match the menu bar
const tray = (fill) => svg(16, 16, `<path fill="${fill}" d="${markPath({ cx: 8, cy: 8, width: 15, small: true })}"/>`);
write("apps/desktop/resources/trayTemplate.png", png(tray("#000"), 16));
write("apps/desktop/resources/trayTemplate@2x.png", png(tray("#000"), 32));
write("apps/desktop/resources/tray-white.png", png(tray("#fff"), 32));
write("apps/desktop/resources/tray-black.png", png(tray("#000"), 32));

write("apps/web/public/app-icon.svg", `${FAVICON}\n`);
write("apps/web/public/app-icon-192.png", png(FULL, 192));
write("apps/web/public/app-icon-512.png", png(FULL, 512));
write("apps/web/public/apple-touch-icon.png", png(FULL, 180));

const poster = (width, height, tako, words = "") => svg(width, height, `<rect width="${width}" height="${height}" fill="${PLUM}"/><path fill="${INK}" d="${markPath(tako)}"/>`
  + `<text x="${width / 2}" y="104" font-family="General Sans Semibold" font-size="28" fill="${INK}" text-anchor="middle">${words}</text>`);
const bmp = (source) => bmp24(new Resvg(source, { font: { fontFiles: FONT_FILES, loadSystemFonts: false } }).render());
const SIDEBAR_TAKO = { cx: 82, cy: 196, width: 124 };
write("build/installerSidebar.bmp", bmp(poster(164, 314, SIDEBAR_TAKO, "hi!")));
write("build/uninstallerSidebar.bmp", bmp(poster(164, 314, SIDEBAR_TAKO, "see you!")));
write("build/installerHeader.bmp", bmp(poster(150, 57, { cx: 118, cy: 29, width: 46, small: true })));
