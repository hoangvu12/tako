import { mkdtempSync, mkdirSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";

import { WORKER_START_MS } from "../document-worker.ts";
import { openMessageFile } from "../message-file.ts";
import { pdfFixture } from "../testing/pdf-fixture.ts";
import { buildZip } from "../testing/zip-fixture.ts";
import { documentTextRoute, type DocumentTextContext } from "./document-text.ts";

const home = mkdtempSync(join(tmpdir(), "dusk-document-text-"));
const work = join(home, "work");
const elsewhere = join(home, "elsewhere");
mkdirSync(work);
mkdirSync(elsewhere);
writeFileSync(join(work, "notes.txt"), "first\nsecond\nthird\n");
writeFileSync(join(work, "photo.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUg==", "base64"));
writeFileSync(join(work, "broken.pdf"), "%PDF-1.7");
writeFileSync(join(elsewhere, "secret.txt"), "not yours");

async function read(body: unknown, deps: Partial<DocumentTextContext> = {}) {
  const json = vi.fn();
  await documentTextRoute({ method: "POST", path: "/api/internal/document-text", res: new EventEmitter() as never, json, readBody: async () => body,
    folders: async () => ({ roots: [work], vmWorkspace: null }), openAttachment: async () => null, ...deps });
  const [, status, payload] = json.mock.calls[0]!;
  return { status: status as number, ...(payload as { text?: string; error?: string }) };
}

it("reads the lines asked for of a text file in the working folder", async () => {
  const { status, text } = await read({ path: "notes.txt", offset: 2, limit: 1 });
  expect(status).toBe(200);
  expect(text).toContain("second");
  expect(text).not.toMatch(/first|third/);
});

it("reads a PDF with its page numbers, and a Word file", async () => {
  writeFileSync(join(work, "cv.pdf"), pdfFixture(["Meera Iyer", "Notice period: 60 days"]));
  writeFileSync(join(work, "cv.docx"), buildZip([{ name: "word/document.xml", data: "<w:document><w:body><w:p><w:r><w:t>Notice period: 30 days</w:t></w:r></w:p></w:body></w:document>" }]));
  expect((await read({ path: "cv.pdf" })).text).toMatch(/\[page 1\][^]*Meera Iyer[^]*\[page 2\][^]*Notice period: 60 days/);
  expect((await read({ path: "cv.docx" })).text).toContain("Notice period: 30 days");
}, WORKER_START_MS + 15_000);

it("reads a file attached to this conversation without asking for the bot's folders, and closes it", async () => {
  const opened = await openMessageFile(join(elsewhere, "secret.txt"), [elsewhere]);
  const { text } = await read({ path: "attached.txt" }, {
    folders: async () => { throw new Error("Desktop is held by the person"); }, openAttachment: async (path) => (path === "attached.txt" ? opened : null),
  });
  expect(text).toContain("not yours");
  expect(opened.handle.fd).toBe(-1);
});

it.each([
  ["a file outside the bot's folders", join(elsewhere, "secret.txt"), "Only files in your working folder"],
  ["a path that escapes with ..", "../elsewhere/secret.txt", "Only files in your working folder"],
  ["a missing file", "nope.txt", "Nothing was found"],
  ["a corrupt PDF", "broken.pdf", "PDF"],
  ["a picture", "photo.png", "no text to read"],
])("refuses %s", async (_name, path, error) => {
  const result = await read({ path });
  expect(result.status).toBe(400);
  expect(result.error).toContain(error);
});

it("refuses a file over 25 MB", async () => {
  writeFileSync(join(work, "oversize.pdf"), "%PDF-1.7");
  truncateSync(join(work, "oversize.pdf"), 25 * 1024 * 1024 + 1);
  expect((await read({ path: "oversize.pdf" })).error).toContain("over 25 MB");
});

it.skipIf(process.platform === "win32")("refuses a link in the working folder to a file outside it", async () => {
  symlinkSync(join(elsewhere, "secret.txt"), join(work, "linked.txt"));
  const result = await read({ path: "linked.txt" });
  expect(result.status).toBe(400);
  expect(result.error).toContain("Only files");
});
