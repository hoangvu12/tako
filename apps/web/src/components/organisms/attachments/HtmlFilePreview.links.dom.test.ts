// @vitest-environment happy-dom
import { expect, it } from "vite-plus/test";
import { htmlPreviewDocument } from "./HtmlFilePreview";

const shown = (source: string) => new DOMParser().parseFromString(htmlPreviewDocument(source), "text/html");

it.each([
  ["a link", '<a target="_self" href="https://example.com">go</a>'],
  ["a link written in capitals", '<A TARGET=_SELF HREF="https://example.com">go</A>'],
  ["a drawn link", '<svg><a target="_self" href="https://example.com"><rect/></a></svg>'],
  ["a drawn link without a target", '<svg><a href="https://example.com"><rect/></a></svg>'],
  ["part of a picture", '<map name="m"><area target="_self" href="https://example.com"></map>'],
])("never lets %s in a previewed page lead the preview to another page", (_, source) => {
  expect(shown(source).querySelector("[href]")!.getAttribute("target")).toBe("_blank");
});

it("keeps the rest of the page as it was written", () => {
  const page = shown('<!doctype html><html lang="vi"><head><style>p{color:red}</style></head><body><p>Hi</p><a target="_self" href="#x">go</a></body></html>');
  expect(page.querySelector("style")!.textContent).toBe("p{color:red}");
  expect(page.querySelector("p")!.textContent).toBe("Hi");
  expect(page.querySelector("a")!.getAttribute("href")).toBe("#x");
});
