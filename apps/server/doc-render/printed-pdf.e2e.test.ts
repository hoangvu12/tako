import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vite-plus/test";
import type { DocumentKind } from "../../../packages/shared/documents.ts";
import { CHROME_PATH } from "../../../scripts/testing/headless-chrome.ts";
import { chromeHost } from "../browser/chrome/resolve.ts";
import { renderDocument } from "./index.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the printed document e2e: no Chrome at TAKO_CDP_CHROME");

describe.skipIf(!enabled)("a document printed as a PDF by the browser", () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-document-pdf-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

  async function pagesOf(title: string, kind: DocumentKind, content: string): Promise<string[]> {
    const made = await renderDocument({ title, kind, content }, "pdf", { host: chromeHost({ dataDir: folder, env: { AGENT_BROWSER_EXECUTABLE_PATH: CHROME_PATH } }), folder });
    if ("error" in made) throw new Error(made.error);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(made.bytes) }).promise;
    return Promise.all(Array.from({ length: pdf.numPages }, async (_, nth) => {
      const page = await pdf.getPage(nth + 1);
      expect(page.getViewport({ scale: 1 })).toMatchObject({ width: 612, height: 792 });
      return (await page.getTextContent()).items.map((item) => ("str" in item ? item.str || " " : "")).join("").replace(/\s+/g, " ").normalize("NFC");
    }));
  }

  it("keeps every Vietnamese letter of the title, paragraphs, list and table, and leaves no file behind", async () => {
    const pages = await pagesOf("Báo cáo tháng Ba – Đà Nẵng", "markdown", "Tiếng Việt được **ưa chuộng** ở đây.\n\n1. Bánh mì ốp la\n2. Xôi gấc\n\n| Hạng mục | Tháng Ba |\n| --- | --- |\n| Doanh thu buổi sáng | 24.900.000 ₫ |");
    expect(pages).toHaveLength(1);
    for (const words of ["Báo cáo tháng Ba – Đà Nẵng", "Tiếng Việt được ưa chuộng ở đây.", "1. Bánh mì ốp la", "2. Xôi gấc", "Hạng mục", "Doanh thu buổi sáng", "24.900.000 ₫", "Báo cáo tháng Ba – Đà Nẵng · page 1 of 1"]) expect(pages[0]).toContain(words);
    expect(readdirSync(folder)).toEqual([]);
  }, 60_000);

  it("prints markup and typed arrows as the letters they are", async () => {
    const [page] = await pagesOf('</style><b>"Q3" \\ -> more', "sheet", 'code,size\n"<script>document.body.textContent = 1</script> &amp;",3x4 -> 12');
    for (const words of ['</style><b>"Q3" \\ -> more', "<script>document.body.textContent = 1</script> &amp;", "3x4 -> 12", '</style><b>"Q3" \\ -> more · page 1 of 1']) expect(page).toContain(words);
  }, 60_000);

  it("breaks a long table over pages with its header row on each", async () => {
    const pages = await pagesOf("Customers", "sheet", `name,city\n${Array.from({ length: 1100 }, (_, nth) => `Customer ${nth},City ${nth}`).join("\n")}`);
    expect(pages.length).toBeGreaterThan(20);
    for (const [nth, page] of pages.entries()) {
      expect(page).toContain("name");
      expect(page).toContain(`Customers · page ${nth + 1} of ${pages.length}`);
    }
    const all = pages.join(" ");
    expect(Array.from({ length: 1100 }, (_, nth) => nth).filter((nth) => !all.includes(`Customer ${nth} `))).toEqual([]);
  }, 60_000);
});
