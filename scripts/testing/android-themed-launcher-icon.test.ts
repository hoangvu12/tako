import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { Resvg } from "@resvg/resvg-js";

const ROOT = new URL("../../", import.meta.url);

describe("Android Material You monochrome launcher icon", () => {
  it("draws the leaning tako with its face in the middle of the 108dp canvas and its body running off the lower right, as the colour icon does", () => {
    const drawable = readFileSync(new URL("apps/mobile/android/app/src/main/res/drawable/ic_launcher_monochrome.xml", ROOT), "utf8");
    const attribute = (name: string) => drawable.match(new RegExp(`android:${name}="([^"]+)"`))![1]!;
    expect(drawable).toContain('android:width="108dp"');
    expect(drawable).toContain('android:height="108dp"');
    expect(drawable).toContain('android:viewportWidth="108"');
    expect(drawable).toContain('android:viewportHeight="108"');
    expect(drawable).toContain('android:fillColor="#FFFFFFFF"');

    const scale = 4;
    const { pixels, width } = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="108" height="108">`
      + `<g transform="translate(${attribute("translateX")} ${attribute("translateY")}) scale(${attribute("scaleX")} ${attribute("scaleY")})">`
      + `<path fill="#ffffff" fill-rule="${attribute("fillType").toLowerCase()}" d="${attribute("pathData")}"/></g></svg>`, { fitTo: { mode: "width", value: 108 * scale } }).render();
    const alphaAt = (x: number, y: number) => pixels[(Math.round(y * scale) * width + Math.round(x * scale)) * 4 + 3];
    expect(alphaAt(54, 54), "body at the centre").toBe(255);
    expect(alphaAt(56.9, 40.8), "upper eye").toBe(0);
    expect(alphaAt(54.3, 65.8), "lower eye").toBe(0);
    expect(alphaAt(64.5, 55.3), "mouth").toBe(0);
    expect(alphaAt(60, 48), "between the upper eye and the mouth").toBe(255);
    expect(alphaAt(25, 25), "upper left, inside the 66dp safe zone").toBe(0);
    expect(alphaAt(24, 54), "left of the body").toBe(0);
    expect(alphaAt(54, 24), "above the head").toBe(0);
    expect(alphaAt(107, 80), "right edge").toBe(255);
    expect(alphaAt(80, 107), "bottom edge").toBe(255);
    expect(alphaAt(107, 107), "lower right corner").toBe(255);
  });

  it("wires <monochrome> in both adaptive launcher icon XMLs", () => {
    for (const file of [
      "apps/mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml",
      "apps/mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml",
    ]) {
      const xml = readFileSync(new URL(file, ROOT), "utf8");
      expect(xml, file).toContain('<monochrome android:drawable="@drawable/ic_launcher_monochrome"/>');
    }
  });
});
