// node apps/mobile/scripts/make-icons.mjs: the phone app's icons and launch images from the logo (build/logo.mjs), so
// the store builds never carry the template art a new Capacitor project starts with
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

import { FONT_FILES } from "../../../build/art/pixel-scene.mjs";
import { GOLD, LOGO_MARK, logoTako, logoTile, svg } from "../../../build/logo.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));

const LIGHT = "#fcfcfc";

function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(named));
  return Buffer.concat([head, named, crc]);
}

/** Google Play refuses a feature graphic with an alpha channel, and resvg always writes one: an image that covers its
 * whole canvas is written as plain 8-bit RGB. */
function png(svg, size, rounded = false) {
  const image = new Resvg(svg, { fitTo: { mode: "width", value: size }, font: { fontFiles: FONT_FILES, loadSystemFonts: false } }).render();
  // android's own launcher shapes are cut out of their square, so those keep their transparency
  if (rounded) return image.asPng();
  const { width, height, pixels } = image;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      if (pixels[from + 3] !== 255) throw new Error("an image left part of its canvas transparent");
      rows[row + 1 + x * 3] = pixels[from];
      rows[row + 2 + x * 3] = pixels[from + 1];
      rows[row + 3 + x * 3] = pixels[from + 2];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function write(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  console.log(path.slice(root.length));
}

const android = join(root, "apps/mobile/android/app/src/main/res");
const legacy = svg(1024, 1024, logoTile({ radius: 180 }));
const FRAME_SHARE_KEEPING_EARS_IN_CIRCLE = 0.86;
const takoInCircle = (circle) => logoTako({ size: circle * FRAME_SHARE_KEEPING_EARS_IN_CIRCLE, x: (1024 - circle * FRAME_SHARE_KEEPING_EARS_IN_CIRCLE) / 2, y: (1024 - circle * FRAME_SHARE_KEEPING_EARS_IN_CIRCLE) / 2 });
const round = svg(1024, 1024, `<clipPath id="round"><circle cx="512" cy="512" r="512"/></clipPath><g clip-path="url(#round)"><rect width="1024" height="1024" fill="${GOLD}"/>${takoInCircle(1024)}</g>`);
// an adaptive icon shows the middle 72 of its 108 dp
const foreground = svg(1024, 1024, takoInCircle((1024 * 72) / 108));
const background = svg(1024, 1024, `<rect width="1024" height="1024" fill="${GOLD}"/>`);
/** android's launch images come in each screen shape; the logo is a fifth of the short side */
const launch = (width, height) => {
  const side = Math.min(width, height) / 5;
  return svg(width, height, `<rect width="${width}" height="${height}" fill="${LIGHT}"/>${logoTile({ size: side, x: (width - side) / 2, y: (height - side) / 2, radius: side * 0.225 })}`);
};
write(join(android, "drawable/splash.png"), png(launch(480, 320), 480));
// Android masks notification small icons by alpha alone.
const STATUS_ICON_MARGIN = 37.5;
const notificationIcon = [
  `<vector xmlns:android="http://schemas.android.com/apk/res/android"`,
  `    android:width="24dp"`,
  `    android:height="24dp"`,
  `    android:viewportWidth="${600 + 2 * STATUS_ICON_MARGIN}"`,
  `    android:viewportHeight="${600 + 2 * STATUS_ICON_MARGIN}">`,
  `    <group android:translateX="${STATUS_ICON_MARGIN}" android:translateY="${STATUS_ICON_MARGIN}">`,
  `        <clip-path android:pathData="M120 0H480A120 120 0 0 1 600 120V480A120 120 0 0 1 480 600H120A120 120 0 0 1 0 480V120A120 120 0 0 1 120 0Z" />`,
  `        <path`,
  `            android:fillColor="#FFFFFFFF"`,
  `            android:fillType="evenOdd"`,
  `            android:pathData="${LOGO_MARK}" />`,
  `    </group>`,
  `</vector>`,
  "",
].join("\n");
write(join(android, "drawable/ic_stat_tako.xml"), notificationIcon);
for (const [density, size, short, long] of [["mdpi", 48, 320, 480], ["hdpi", 72, 480, 800], ["xhdpi", 96, 720, 1280], ["xxhdpi", 144, 960, 1600], ["xxxhdpi", 192, 1280, 1920]]) {
  write(join(android, `mipmap-${density}/ic_launcher.png`), png(legacy, size, true));
  write(join(android, `mipmap-${density}/ic_launcher_round.png`), png(round, size, true));
  write(join(android, `mipmap-${density}/ic_launcher_foreground.png`), png(foreground, Math.round(size * 2.25), true));
  write(join(android, `mipmap-${density}/ic_launcher_background.png`), png(background, Math.round(size * 2.25)));
  write(join(android, `drawable-port-${density}/splash.png`), png(launch(short, long), short));
  write(join(android, `drawable-land-${density}/splash.png`), png(launch(long, short), long));
}
const THEMED_FRAME = 72 * FRAME_SHARE_KEEPING_EARS_IN_CIRCLE, THEMED_CORNER = +((108 - THEMED_FRAME) / 2).toFixed(3);
const monochromeLauncher = [
  `<vector xmlns:android="http://schemas.android.com/apk/res/android"`,
  `    android:width="108dp"`,
  `    android:height="108dp"`,
  `    android:viewportWidth="108"`,
  `    android:viewportHeight="108">`,
  `    <group android:translateX="${THEMED_CORNER}" android:translateY="${THEMED_CORNER}" android:scaleX="${THEMED_FRAME / 600}" android:scaleY="${THEMED_FRAME / 600}">`,
  `        <path`,
  `            android:fillColor="#FFFFFFFF"`,
  `            android:fillType="evenOdd"`,
  `            android:pathData="${LOGO_MARK}" />`,
  `    </group>`,
  `</vector>`,
  "",
].join("\n");
write(join(android, "drawable/ic_launcher_monochrome.xml"), monochromeLauncher);

/** google play rounds the listing icon's corners itself */
const play = join(root, "docs/store/play");
write(join(play, "icon-512.png"), png(svg(1024, 1024, logoTile()), 512));
write(join(play, "feature-graphic.png"), png(svg(1024, 500, `<rect width="1024" height="500" fill="${GOLD}"/>${logoTako({ size: 520, x: 530, y: 30 })}`
  + `<text x="110" y="286" font-family="General Sans Semibold" font-size="104" letter-spacing="-2.6" fill="#000">Tako</text>`), 1024));
