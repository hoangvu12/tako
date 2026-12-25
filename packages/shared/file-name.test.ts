import { describe, expect, it } from "vite-plus/test";

import { titledFileName } from "./file-name.ts";

const pdf = (title: string) => titledFileName(title, ".pdf", "document");

describe("a file named after a title", () => {
  it("keeps the letters of every script, accents and emoji", () => {
    expect(pdf("Báo cáo quán cà phê tháng Ba – Đà Nẵng")).toBe("Báo cáo quán cà phê tháng Ba – Đà Nẵng.pdf");
    expect(pdf("Đà Nẵng".normalize("NFD"))).toBe("Đà Nẵng.pdf");
    expect(pdf("三月の売上報告（最終版）")).toBe("三月の売上報告（最終版）.pdf");
    expect(pdf("Party 🎉 👩‍👩‍👧 plan")).toBe("Party 🎉 👩‍👩‍👧 plan.pdf");
  });

  it("drops what a file system refuses and falls back to a plain word", () => {
    expect(pdf("Q4: Stripe / Meta\n\"final\"\u202e?")).toBe("Q4 Stripe Meta final.pdf");
    expect(pdf(" ..\\../etc. . ")).toBe("etc.pdf");
    expect(pdf('<>:"/\\|?*')).toBe("document.pdf");
    expect(pdf("...")).toBe("document.pdf");
  });

  it("steps aside from the names Windows keeps for devices", () => {
    expect(pdf("CON")).toBe("_CON.pdf");
    expect(pdf("nul.backup")).toBe("_nul.backup.pdf");
    expect(pdf("Contract")).toBe("Contract.pdf");
  });

  it("fits a long title into 180 bytes without cutting a letter or the ending", () => {
    expect(pdf("a".repeat(300))).toBe(`${"a".repeat(176)}.pdf`);
    expect(pdf("報".repeat(300))).toBe(`${"報".repeat(58)}.pdf`);
    expect(pdf("👩‍👩‍👧".repeat(300))).toBe(`${"👩‍👩‍👧".repeat(9)}.pdf`);
  });
});
