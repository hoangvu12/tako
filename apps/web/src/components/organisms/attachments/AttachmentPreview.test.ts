import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";

import { MarkdownImagePreview } from "./MarkdownImagePreview";
import { OutsideWorkspaceFile } from "./OutsideWorkspaceFile";
import { isExternalImageSource } from "./external-images";
import { messageImagePreviewUrl } from "./message-file";
import { previewImage } from "./AttachmentThumbnail";
import { saveFailureText } from "./use-file-save";
import { canonicalDownloadFilename, contentDispositionFilename, safeDownloadFilename } from "@/lib/download-filename";

describe("attachment download filenames", () => {
  it("prefers the UTF-8 server filename and makes it portable", () => {
    expect(contentDispositionFilename(
      `attachment; filename="fallback.md"; filename*=UTF-8''..%2Fnotes%2Fr%C3%A9sum%C3%A9%20%22final%22.md`,
    )).toBe("résumé _final_.md");
    expect(safeDownloadFilename("../../AUX.txt")).toBe("_AUX.txt");
    expect(safeDownloadFilename(`bad\u202ename\ud800.txt`)).toBe("badname.txt");
  });

  it("uses a safe fallback when the response has no filename", () => {
    expect(canonicalDownloadFilename({
      fallback: "../reports/quarterly?.pdf",
      source: "/private/attachment.pdf",
      mime: "application/pdf",
    })).toBe("quarterly_.pdf");
  });

  it("lets image bytes or their canonical source override a spoofed extension", () => {
    expect(canonicalDownloadFilename({
      contentDisposition: `attachment; filename="setup.exe"`,
      source: "/private/opaque",
      mime: "image/png",
    })).toBe("setup.png");
    expect(canonicalDownloadFilename({
      contentDisposition: `attachment; filename="holiday.pdf"`,
      source: "/api/attachments/123.jpeg?download=1",
    })).toBe("holiday.jpeg");
  });
});

describe("external image privacy", () => {
  it("classifies the image source independently from an outer link", () => {
    expect(isExternalImageSource("https://assets.example/image.png")).toBe(true);
    expect(isExternalImageSource("//assets.example/image.png")).toBe(true);
    expect(isExternalImageSource("https:assets.example/image.png")).toBe(true);
    expect(isExternalImageSource("https:/assets.example/image.png")).toBe(true);
    expect(isExternalImageSource("https:\\assets.example\\image.png")).toBe(true);
    expect(isExternalImageSource("HTTP:assets.example/pixel.gif")).toBe(true);
    expect(isExternalImageSource("/\t/assets.example/pixel.gif")).toBe(true);
    expect(isExternalImageSource("/\n/assets.example/pixel.gif")).toBe(true);
    expect(isExternalImageSource("/\r/assets.example/pixel.gif")).toBe(true);
    expect(isExternalImageSource("\\\\assets.example\\pixel.gif")).toBe(true);
    expect(isExternalImageSource("/api/attachments/image.png")).toBe(false);
  });
});

describe("attachment preview surfaces", () => {
  it("keeps remote Markdown images private until explicitly loaded", () => {
    const html = renderToStaticMarkup(createElement(MarkdownImagePreview, {
      src: "https://assets.example/preview.png?signature=abc",
      name: "Result image",
      openUrl: "https://assets.example/preview.png?signature=abc",
    }));

    expect(html).toContain("External image hidden for privacy");
    expect(html).toContain("Load image");
    expect(html).not.toContain("src=\"https://assets.example/preview.png?signature=abc\"");
    expect(html).toContain("https://assets.example/preview.png?signature=abc");
  });

  it("offers the original in the app's language", () => {
    setLocale("de");
    try {
      expect(renderToStaticMarkup(createElement(MarkdownImagePreview, {
        src: "https://assets.example/a.png", name: "Result image", openUrl: "https://assets.example/a.png",
      }))).toContain("Original öffnen");
    } finally {
      setLocale("en");
    }
  });

  it("does not need an outer link to hide a remote Markdown image", () => {
    const html = renderToStaticMarkup(createElement(MarkdownImagePreview, {
      src: "//assets.example/preview.png",
      name: "Result image",
    }));

    expect(html).toContain("External image hidden for privacy");
    expect(html).not.toContain("src=\"//assets.example/preview.png\"");
  });

  it("uses the stored image extension for downloads, not the display label", () => {
    expect(previewImage(
      "/store/123e4567-e89b-12d3-a456-426614174000.png",
      "quarterly-report.pdf",
    )?.downloadName).toBe("quarterly-report.png");
  });
});

describe("Show in folder for a file outside the workspace", () => {
  const render = (filePath: string) => renderToStaticMarkup(createElement(OutsideWorkspaceFile, { filePath }));

  it("offers the reveal only for an absolute local path, and only in the local desktop app", () => {
    vi.stubGlobal("window", { takoDesktop: { revealInFolder: vi.fn() } });
    try {
      expect(render("/Users/milo/_draft/ollama-gen.js")).toContain("Show in folder");
      expect(render("C:\\Users\\Milo\\_draft\\ollama-gen.js")).toContain("Show in folder");
      for (const filePath of ["_draft/ollama-gen.js", "\\\\server\\share\\ollama-gen.js"]) {
        expect(render(filePath)).not.toContain("Show in folder");
        expect(render(filePath)).toContain(`>${filePath}</code>`);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a failed save", () => {
  it("explains a file outside the working folder instead of echoing the server", () => {
    const server = "the linked file is outside this conversation's workspace";
    expect(saveFailureText({ reason: server, outsideWorkspace: true }))
      .toBe("This file is outside this chat's working folder, so it can't be saved from here");
    expect(saveFailureText({ reason: "the linked file is unavailable", outsideWorkspace: false }))
      .toBe("the linked file is unavailable");
  });
});

describe("local Markdown image lifecycle", () => {
  it("builds a path-free, directly streamable message preview URL", () => {
    expect(messageImagePreviewUrl(
      { threadId: "thread-one", messageId: "message-two" },
      42,
    )).toBe(
      "/api/threads/thread-one/messages/message-two/file?preview=1&ref=42",
    );
  });
});
