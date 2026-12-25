import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vite-plus/test";

import { chromeHost } from "../browser/chrome/resolve.ts";
import { renderDocument } from "./index.ts";

const PRINTER = { host: chromeHost({ dataDir: "" }), folder: "" };
const REPORT = "# Weekly report\n\nRevenue grew **12%** week over week.\n\n- Gross: $3,735\n- Refunds: $249 – one duplicate charge\n\n| Campaign | Spend | ROAS |\n| --- | --- | --- |\n| Prospecting | 1,840 | 2.87 |\n| Retargeting | 420 | 5.84 |\n";

/** The entries of a ZIP: name and inflated text. */
function unzip(bytes: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
    const size = bytes.readUInt32LE(at + 18), nameLength = bytes.readUInt16LE(at + 26), extra = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 30, at + 30 + nameLength).toString("utf8");
    const start = at + 30 + nameLength + extra;
    out.set(name, inflateRawSync(bytes.subarray(start, start + size)).toString("utf8"));
    at = start + size;
  }
  return out;
}

describe("a document as a file", () => {
  it("makes a spreadsheet of a sheet or a document's table, numbers as numbers and nothing as a formula", async () => {
    const made = await renderDocument({ title: "Expenses", kind: "sheet", content: "date,vendor,amount\n2026-11-17,AWS,312.88\n2026-11-18,=HYPERLINK(1),\"1,200\"" }, "xlsx", PRINTER);
    if ("error" in made) throw new Error(made.error);
    const sheet = unzip(made.bytes).get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain('<c r="C2"><v>312.88</v></c>');
    expect(sheet).toContain('<c r="C3"><v>1200</v></c>');
    expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(1)</t>');
    expect(sheet).not.toContain("<f>");
    const fromReport = await renderDocument({ title: "Weekly report", kind: "markdown", content: REPORT }, "xlsx", PRINTER);
    if ("error" in fromReport) throw new Error(fromReport.error);
    expect(unzip(fromReport.bytes).get("xl/worksheets/sheet1.xml")).toContain("Prospecting");
    expect(await renderDocument({ title: "Notes", kind: "markdown", content: "just words" }, "xlsx", PRINTER)).toMatchObject({ error: expect.stringContaining("no table") });
  });

  it("makes a Word file with the headings, items and table", async () => {
    const made = await renderDocument({ title: "Weekly report", kind: "markdown", content: REPORT }, "docx", PRINTER);
    if ("error" in made) throw new Error(made.error);
    const body = unzip(made.bytes).get("word/document.xml")!;
    expect(body).toContain("Weekly report");
    expect(body).toContain("•\tGross: $3,735");
    expect(body).toContain("<w:tbl>");
  });

  it("shows the codes a web page about HTML explains, instead of the signs they stand for", async () => {
    const made = await renderDocument({ title: "Escaping", kind: "html", content: "<p>Write &amp;lt; for a less-than sign, as in 1 &lt; 2 &ndash; always.</p>" }, "docx", PRINTER);
    if ("error" in made) throw new Error(made.error);
    expect(unzip(made.bytes).get("word/document.xml")).toContain("Write &amp;lt; for a less-than sign, as in 1 &lt; 2 \u2013 always.");
  });
});
