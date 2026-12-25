// node apps/mobile/scripts/make-icons.mjs: the phone app's icons and launch images from the logo (build/logo.mjs), so
// the store builds never carry the template art a new Capacitor project starts with
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

import { FONT_FILES, opaquePng72 } from "../../../build/art/pixel-scene.mjs";
import { INK, PLUM, logoTako, logoTile, markPath, svg } from "../../../build/logo.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));

const LIGHT = "#fcfcfc";

function png(svg, size, rounded = false) {
  const image = new Resvg(svg, { fitTo: { mode: "width", value: size }, font: { fontFiles: FONT_FILES, loadSystemFonts: false } }).render();
  // android's own launcher shapes are cut out of their square, so those keep their transparency
  return rounded ? image.asPng() : opaquePng72(image);
}

function write(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  console.log(path.slice(root.length));
}

const android = join(root, "apps/mobile/android/app/src/main/res");
const legacy = svg(1024, 1024, logoTile({ radius: 180 }));
const round = svg(1024, 1024, logoTile({ radius: 512 }));
const foreground = svg(1024, 1024, `<path fill="${INK}" d="${markPath({ cx: 512, cy: 512, width: 1024 * 0.46 })}"/>`);
const background = svg(1024, 1024, `<rect width="1024" height="1024" fill="${PLUM}"/>`);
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
write(join(play, "icon-512.png"), png(svg(1024, 1024, logoTile()), 512));
write(join(play, "feature-graphic.png"), png(svg(1024, 500, `<rect width="1024" height="500" fill="${PLUM}"/><path fill="${INK}" d="${markPath({ cx: 373, cy: 250, width: 280 })}"/>`
  + `<text x="565" y="286" font-family="General Sans Semibold" font-size="104" letter-spacing="-2.6" fill="${INK}">Tako</text>`), 1024));
