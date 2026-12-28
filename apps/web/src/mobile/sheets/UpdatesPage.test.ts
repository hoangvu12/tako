import { beforeAll, describe, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { parseLatestFeed } from "../../../../../packages/shared/release-notes";
import { phoneAppRow, serverRow } from "./UpdatesPage";

beforeAll(() => setLocale("en"));
const feed = (android?: object) => parseLatestFeed({ v: 1, version: "0.2.31", ...(android ? { android } : {}) });
const apk = "https://github.com/hoangvu12/tako/releases/download/v1.2.12/Tako-1.2.12.apk";

describe("this phone's row", () => {
  it("on Android, offers the newer APK when one is out", () => {
    expect(phoneAppRow("android", "1.2.9", { value: feed({ version: "1.2.12", code: 13, url: apk }), failed: false }))
      .toEqual({ detail: "1.2.12 is out", value: "Download", url: apk });
  });

  it("on Android, says up to date, also when no phone app was released, and can check again after a failed read", () => {
    expect(phoneAppRow("android", "1.2.12", { value: feed({ version: "1.2.12", url: apk }), failed: false })).toEqual({ detail: "You're up to date" });
    expect(phoneAppRow("android", "1.2.9", { value: feed(), failed: false })).toEqual({ detail: "You're up to date" });
    expect(phoneAppRow("android", "1.2.9", { value: null, failed: true })).toEqual({ detail: "Couldn't check for updates. Try again.", value: "Check for updates" });
  });
});

describe("the server's row", () => {
  const server = { current: "0.2.29", install: "npm" as const, available: true, latest: "0.2.31", releaseUrl: "https://github.com/hoangvu12/tako/releases/tag/v0.2.31" };

  it("says a new version is out and how, for a server inside the desktop app", () => {
    expect(serverRow({ value: { ...server, install: "desktop" }, failed: false }))
      .toEqual({ label: "Server 0.2.29", detail: "0.2.31 is out. Updates with the Tako app on that computer" });
  });

  it("copies the command for anyone else, and links the release when there is none", () => {
    expect(serverRow({ value: { ...server, command: "tako update" }, failed: false }))
      .toEqual({ label: "Server 0.2.29", detail: "0.2.31 is out. Update with: tako update", value: "Copy", act: "copy" });
    expect(serverRow({ value: server, failed: false }).act).toBe("release");
  });

  it("says up to date, and can check again after a failure", () => {
    expect(serverRow({ value: { current: "0.2.31", install: "npm", available: false, latest: "0.2.31" }, failed: false }).detail).toBe("You're up to date");
    expect(serverRow({ value: null, failed: true }).act).toBe("check");
  });
});
