import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { Resvg } from "@resvg/resvg-js";
// @ts-expect-error plain Node ESM script with no .d.ts
import { markPath, svg } from "../../build/logo.mjs";

const ROOT = new URL("../../", import.meta.url);

describe("Android notification monochrome icon", () => {
  it("draws the tako solid with its closed eyes and mouth cut out apart from each other, inside the 24dp viewport", () => {
    const pathData = markPath({ cx: 9, cy: 9, width: 16, small: true });
    const scale = 8;
    const { pixels, width } = new Resvg(svg(18, 18, `<path fill="#ffffff" d="${pathData}"/>`), { fitTo: { mode: "width", value: 18 * scale } }).render();
    const alphaAt = (x: number, y: number) => pixels[(Math.round(y * scale) * width + Math.round(x * scale)) * 4 + 3];
    expect(alphaAt(9, 13), "body").toBe(255);
    expect(alphaAt(4.8, 8.3), "left eye").toBe(0);
    expect(alphaAt(13.2, 8.3), "right eye").toBe(0);
    expect(alphaAt(8, 10.9), "left half of the mouth").toBe(0);
    expect(alphaAt(10, 10.9), "right half of the mouth").toBe(0);
    expect(alphaAt(8.1, 10.1), "left notch of the cat mouth").toBe(255);
    expect(alphaAt(9.9, 10.1), "right notch of the cat mouth").toBe(255);
    expect(alphaAt(9, 8.2), "between the eyes").toBe(255);
    expect(alphaAt(6.6, 9.4), "between the left eye and the mouth").toBe(255);
    expect(alphaAt(11.4, 9.4), "between the right eye and the mouth").toBe(255);
    for (let i = 0; i < 18 * scale; i++) {
      expect(alphaAt(i / scale, 0), "top edge").toBe(0);
      expect(alphaAt(0, i / scale), "left edge").toBe(0);
    }
  });

  it("ships a white monochrome vector drawable wired in AndroidManifest.xml", () => {
    const manifest = readFileSync(new URL("apps/mobile/android/app/src/main/AndroidManifest.xml", ROOT), "utf8");
    expect(manifest).toMatch(
      /android:name="com\.google\.firebase\.messaging\.default_notification_icon"\s+android:resource="@drawable\/ic_stat_duskbot"/,
    );

    const drawable = readFileSync(new URL("apps/mobile/android/app/src/main/res/drawable/ic_stat_duskbot.xml", ROOT), "utf8");
    expect(drawable).toContain('android:width="24dp"');
    expect(drawable).toContain('android:height="24dp"');
    expect(drawable).toContain('android:fillColor="#FFFFFFFF"');
    expect(drawable).toContain(`android:pathData="${markPath({ cx: 9, cy: 9, width: 16, small: true })}"`);
  });
});
