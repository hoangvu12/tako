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

  it("keeps phone numbers, postcodes and long ids in a spreadsheet as they are written", async () => {
    const made = await renderDocument({ title: "Orders", kind: "sheet", content: "phone,postcode,order,price\n0901234567,01067,1234567890123456789,0.50" }, "xlsx", PRINTER);
    if ("error" in made) throw new Error(made.error);
    const row = unzip(made.bytes).get("xl/worksheets/sheet1.xml")!.split('<row r="2">')[1]!;
    expect([...row.matchAll(/<t [^>]*>([^<]*)<\/t>/g)].map((text) => text[1])).toEqual(["0901234567", "01067", "1234567890123456789"]);
    expect(row).toContain("<v>0.50</v>");
  });

  it.each([["0.000000000000001", true], ["1234567890123.4500", true], ["123456789012345", true], ["1234567890123456", false], ["0.1234567890123456", false]])("stores %s in a spreadsheet as a number: %s", async (value, asNumber) => {
    const made = await renderDocument({ title: "Values", kind: "sheet", content: `value\n${value}` }, "xlsx", PRINTER);
    if ("error" in made) throw new Error(made.error);
    expect(unzip(made.bytes).get("xl/worksheets/sheet1.xml")).toContain(asNumber ? `<v>${value}</v>` : `>${value}</t>`);
  });

  it.each(["csv", "md"] as const)("makes a CSV of a sheet in which no cell runs as a formula, asked for as %s", async (format) => {
    const made = await renderDocument({ title: "Expenses", kind: "sheet", content: 'vendor,amount\n"=HYPERLINK(""https://example.com"")",-12.50\n"Smith, Ana",@SUM(1)' }, format, PRINTER);
    if ("error" in made) throw new Error(made.error);
    expect(made.extension).toBe("csv");
    expect(made.bytes.toString("utf8")).toBe(`vendor,amount\r\n"'=HYPERLINK(""https://example.com"")",-12.50\r\n"Smith, Ana","'@SUM(1)"`);
  });

  it("makes a Word file with the headings, items and table", async () => {
    const made = await renderDocument({ title: "Weekly report", kind: "markdown", content: REPORT }, "docx", PRINTER);
    if ("error" in made) throw new Error(made.error);
    const body = unzip(made.bytes).get("word/document.xml")!;
    expect(body).toContain("Weekly report");
    expect(body).toContain("•\tGross: $3,735");
    expect(body).toContain("<w:tbl>");
  });

  it("keeps a web page's table a table, in a Word file and as a spreadsheet", async () => {
    const page = { title: "Prices", kind: "html" as const, content: `<h1>Prices</h1><p>Per month.</p><table class="t"><caption>In euro</caption><thead><tr><th>Plan</th><th>Seats | places</th></tr></thead>
      <tbody><tr><td><b>Small</b></td><td>12</td></tr><tr><td>Large<br>team</td><td>30</td></tr></tbody></table><p>Ask us for more.</p>` };
    const word = await renderDocument(page, "docx", PRINTER);
    if ("error" in word) throw new Error(word.error);
    const body = unzip(word.bytes).get("word/document.xml")!;
    const cells = [...body.matchAll(/<w:tc>.*?<w:t [^>]*>([^<]*)<\/w:t>/g)].map((cell) => cell[1]);
    expect(cells).toEqual(["Plan", "Seats | places", "Small", "12", "Large team", "30"]);
    for (const around of ["Per month.", "In euro", "Ask us for more."]) expect(body).toContain(around);
    const csv = await renderDocument(page, "csv", PRINTER);
    if ("error" in csv) throw new Error(csv.error);
    expect(csv.bytes.toString("utf8")).toBe("Plan,Seats | places\r\nSmall,12\r\nLarge team,30");
  });

  it("exports the table a web page shows, not one its script or a comment holds", async () => {
    const page = `<!-- <table><tr><td>old</td></tr></table> --><script>const row = "<table><tr><td>from a script</td></tr></table>";</script>
      <style>/* <table><tr><td>from a style</td></tr></table> */</style><table><tr><th>Plan</th></tr><tr><td>Small</td></tr></table>`;
    const csv = await renderDocument({ title: "Prices", kind: "html", content: page }, "csv", PRINTER);
    if ("error" in csv) throw new Error(csv.error);
    expect(csv.bytes.toString("utf8")).toBe("Plan\r\nSmall");
  });

  it("keeps every value of a web page's table under its own heading when cells span rows or columns", async () => {
    const page = `<table><tr><th rowspan="2">Region</th><th colspan='2'>Sales</th><th rowspan=2>Total</th></tr><tr><th>May</th><th>June</th></tr>
      <tr><td rowspan="0">North</td><td>1</td><td>2</td><td>3</td></tr><tr><td>4</td><td>5</td><td>9</td></tr></table>`;
    const csv = await renderDocument({ title: "Sales", kind: "html", content: page }, "csv", PRINTER);
    if ("error" in csv) throw new Error(csv.error);
    expect(csv.bytes.toString("utf8")).toBe("Region,Sales,,Total\r\n,May,June,\r\nNorth,1,2,3\r\n,4,5,9");
  });

  it("shows the codes a web page about HTML explains, instead of the signs they stand for", async () => {
    const made = await renderDocument({ title: "Escaping", kind: "html", content: "<p>Write &amp;lt; for a less-than sign, as in 1 &lt; 2 &ndash; always.</p>" }, "docx", PRINTER);
    if ("error" in made) throw new Error(made.error);
    expect(unzip(made.bytes).get("word/document.xml")).toContain("Write &amp;lt; for a less-than sign, as in 1 &lt; 2 \u2013 always.");
  });
});
