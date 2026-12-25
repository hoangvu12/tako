// node apps/mobile/scripts/make-icons.mjs: the phone app's icons and launch images from the logo (build/logo.mjs), so
// the store builds never carry the template art a new Capacitor project starts with
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

import { FONT_FILES } from "../../../build/art/pixel-scene.mjs";
import { GOLD, INK, PLUM, logoTako, logoTile, markPath, svg } from "../../../build/logo.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));

const LIGHT = "#fcfcfc";
const DARK = "#121212";

function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(named));
  return Buffer.concat([head, named, crc]);
}

/** App Store Connect refuses an icon with an alpha channel, and resvg always writes one: every image here covers its
 * whole canvas, so it is written as plain 8-bit RGB. */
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

/** ios masks the icon itself and refuses transparency, so the logo runs to every edge */
const iosIcon = svg(1024, 1024, logoTile());

/** the launch image is a square the storyboard fills the screen with, so the logo sits small in the middle of the app's
 * own first-paint colour and survives the crop on every screen shape */
const splash = (ground) => svg(2732, 2732, `<rect width="2732" height="2732" fill="${ground}"/>${logoTile({ size: 320, x: 1206, y: 1206, radius: 72 })}`);

const ios = join(root, "apps/mobile/ios/App/App/Assets.xcassets");
write(join(ios, "AppIcon.appiconset/AppIcon-512@2x.png"), png(iosIcon, 1024));
/** xcode's asset catalog wants the dark icon on a transparent background, which the system fills in, and the tinted icon
 * as a greyscale image; the white tako alone is both */
const iosMark = png(svg(1024, 1024, `<path fill="${INK}" d="${markPath({ cx: 512, cy: 512, width: 620 })}"/>`), 1024, true);
write(join(ios, "AppIcon.appiconset/AppIcon-dark.png"), iosMark);
write(join(ios, "AppIcon.appiconset/AppIcon-tinted.png"), iosMark);
write(join(ios, "Splash.imageset/splash-light.png"), png(splash(LIGHT), 2732));
write(join(ios, "Splash.imageset/splash-dark.png"), png(splash(DARK), 2732));
writeFileSync(join(ios, "Splash.imageset/Contents.json"), `${JSON.stringify({
  images: [
    { idiom: "universal", filename: "splash-light.png", scale: "1x" },
    { idiom: "universal", filename: "splash-dark.png", scale: "1x", appearances: [{ appearance: "luminosity", value: "dark" }] },
  ],
  info: { version: 1, author: "xcode" },
}, null, 2)}\n`);

const android = join(root, "apps/mobile/android/app/src/main/res");
const legacy = svg(1024, 1024, logoTile({ radius: 180 }));
/** a launcher may cut its icon to a circle: the tako's frame is drawn this much of the circle wide, so its ears stay inside */
const FRAME_IN_CIRCLE = 0.86;
const takoInCircle = (circle) => logoTako({ size: circle * FRAME_IN_CIRCLE, x: (1024 - circle * FRAME_IN_CIRCLE) / 2, y: (1024 - circle * FRAME_IN_CIRCLE) / 2 });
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
const notificationIcon = [
  `<vector xmlns:android="http://schemas.android.com/apk/res/android"`,
  `    android:width="24dp"`,
  `    android:height="24dp"`,
  `    android:viewportWidth="18"`,
  `    android:viewportHeight="18">`,
  `    <path`,
  `        android:fillColor="#FFFFFFFF"`,
  `        android:fillType="nonZero"`,
  `        android:pathData="${markPath({ cx: 9, cy: 9, width: 16, small: true })}" />`,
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
// Android 13+ Material You themed launcher icon layer: a 108dp adaptive canvas whose safe zone is the central 66dp.
const monochromeLauncher = [
  `<vector xmlns:android="http://schemas.android.com/apk/res/android"`,
  `    android:width="108dp"`,
  `    android:height="108dp"`,
  `    android:viewportWidth="108"`,
  `    android:viewportHeight="108">`,
  `    <path`,
  `        android:fillColor="#FFFFFFFF"`,
  `        android:fillType="nonZero"`,
  `        android:pathData="${markPath({ cx: 54, cy: 54, width: 49 })}" />`,
  `</vector>`,
  "",
].join("\n");
write(join(android, "drawable/ic_launcher_monochrome.xml"), monochromeLauncher);

/** google play rounds the listing icon's corners itself */
const play = join(root, "docs/store/play");
write(join(play, "icon-512.png"), png(iosIcon, 512));
write(join(play, "feature-graphic.png"), png(svg(1024, 500, `<rect width="1024" height="500" fill="${PLUM}"/><path fill="${INK}" d="${markPath({ cx: 373, cy: 250, width: 280 })}"/>`
  + `<text x="565" y="286" font-family="General Sans Semibold" font-size="104" letter-spacing="-2.6" fill="${INK}">Tako</text>`), 1024));
