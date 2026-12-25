import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { Resvg } from "@resvg/resvg-js";

const ROOT = new URL("../../", import.meta.url);
const drawable = readFileSync(new URL("apps/mobile/android/app/src/main/res/drawable/ic_stat_tako.xml", ROOT), "utf8");
const attribute = (name: string) => drawable.match(new RegExp(`android:${name}="([^"]+)"`))![1]!;

describe("Android notification monochrome icon", () => {
  it("draws the leaning tako solid with its two eyes and its mouth cut out, inside a rounded frame that leaves the icon's edges empty", () => {
    const view = Number(attribute("viewportWidth")), margin = Number(attribute("translateX"));
    const [frame, tako] = [...drawable.matchAll(/android:pathData="([^"]+)"/g)].map((found) => found[1]!);
    const { pixels, width } = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${view} ${view}" width="${view}" height="${view}">`
      + `<g transform="translate(${margin} ${attribute("translateY")})"><clipPath id="frame"><path d="${frame}"/></clipPath>`
      + `<path clip-path="url(#frame)" fill="#ffffff" fill-rule="${attribute("fillType").toLowerCase()}" d="${tako}"/></g></svg>`).render();
    const alphaAt = (x: number, y: number) => pixels[(Math.round(y) * width + Math.round(x)) * 4 + 3];
    const inFrame = (x: number, y: number) => alphaAt(x + margin, y + margin);
    expect(inFrame(300, 300), "body").toBe(255);
    expect(inFrame(300, 30), "top of the head").toBe(255);
    expect(inFrame(328, 172), "upper eye").toBe(0);
    expect(inFrame(303, 414), "lower eye").toBe(0);
    expect(inFrame(402, 313), "mouth").toBe(0);
    expect(inFrame(330, 250), "between the upper eye and the mouth").toBe(255);
    expect(inFrame(40, 40), "beside the ear").toBe(0);
    expect(inFrame(60, 300), "left of the body").toBe(0);
    expect(inFrame(560, 560), "body just inside the frame's round corner").toBe(255);
    expect(inFrame(595, 595), "outside the frame's round corner").toBe(0);
    for (let i = 0; i < view; i++) {
      expect(alphaAt(i, 0), "top edge").toBe(0);
      expect(alphaAt(0, i), "left edge").toBe(0);
      expect(alphaAt(i, view - 1), "bottom edge").toBe(0);
      expect(alphaAt(view - 1, i), "right edge").toBe(0);
    }
  });

  it("ships a white monochrome vector drawable wired in AndroidManifest.xml", () => {
    const manifest = readFileSync(new URL("apps/mobile/android/app/src/main/AndroidManifest.xml", ROOT), "utf8");
    expect(manifest).toMatch(
      /android:name="com\.google\.firebase\.messaging\.default_notification_icon"\s+android:resource="@drawable\/ic_stat_tako"/,
    );

    expect(drawable).toContain('android:width="24dp"');
    expect(drawable).toContain('android:height="24dp"');
    expect(drawable).toContain('android:fillColor="#FFFFFFFF"');
  });
});
