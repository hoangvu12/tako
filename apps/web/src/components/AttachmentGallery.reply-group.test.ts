import { describe, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { replyAttachmentGroup } from "./AttachmentGallery";

setLocale("en");
const deliver = (name: string, path = `/store/${name}`) => ({ kind: "file" as const, path, mime: "text/markdown", name });

describe("files under a reply", () => {
  it("drops a file the text links inline, so it shows once", () => {
    const text = "Updated [DESIGN_SYSTEM.md](/work/DESIGN_SYSTEM.md) and [MEMORY.md](/work/MEMORY.md).";
    expect(replyAttachmentGroup(text, [])).toEqual({ images: [], pictures: [], files: [], delivered: {} });
  });

  it("lets an inline link stand for the same file delivered with attach_file", () => {
    const text = "See [DESIGN_SYSTEM.md](/work/DESIGN_SYSTEM.md).";
    const group = replyAttachmentGroup(text, [deliver("DESIGN_SYSTEM.md"), deliver("report.pdf")]);
    expect(group.delivered).toEqual({ "DESIGN_SYSTEM.md": "/store/DESIGN_SYSTEM.md" });
    expect(group.files.map((file) => file.name)).toEqual(["report.pdf"]);
  });

  it("keeps two deliveries with one name as chips, a link can't pick between them", () => {
    const group = replyAttachmentGroup("[a.md](/work/a.md)", [deliver("a.md", "/store/1"), deliver("a.md", "/store/2")]);
    expect(group.delivered).toEqual({});
    expect(group.files.map((file) => file.path)).toEqual(["/store/1", "/store/2"]);
  });

  it("keeps a player for a linked clip and the delivered images", () => {
    const group = replyAttachmentGroup("Here is [demo.mp4](/work/demo.mp4)", [{ kind: "image", path: "/store/aaaa.png" }]);
    expect(group.images).toEqual(["/store/aaaa.png"]);
    expect(group.files.map((file) => file.name)).toEqual(["demo.mp4"]);
  });
});
