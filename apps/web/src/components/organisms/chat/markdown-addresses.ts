import { defaultUrlTransform } from "react-markdown";
import { looksLikeThreadRefUrl } from "@/lib/thread-refs";
import { isPlaceUrl } from "../../../../../../packages/shared/app-places";

const WINDOWS_PATH = /^[a-zA-Z]:[\\/]/;
const FILE_URL_WINDOWS_DRIVE = /^\/[a-z]:[\\/]/i;
const isProtocolRelativeWebUrl = (href: string) => href.startsWith("//");
const restorePercentEncodedBackslashes = (url: string) => (/^[a-zA-Z]:%5C/i.test(url) ? url.replace(/%5C/gi, "\\") : url);
const absolutePath = (value: string): string | null => {
  if (value.startsWith("/") || WINDOWS_PATH.test(value)) return value;
  return null;
};

export const localFilePath = (href?: string): string | null => {
  if (!href) return null;
  if (/^file:\/\//i.test(href)) {
    try {
      const url = new URL(href);
      if (url.username || url.password || url.port || url.search || url.hash) return null;
      const path = decodeURIComponent(url.pathname);
      if (url.hostname && url.hostname !== "localhost") return `//${url.hostname}${path}`;
      return FILE_URL_WINDOWS_DRIVE.test(path) ? path.slice(1) : absolutePath(path);
    } catch {
      return null;
    }
  }
  if (href.startsWith("\\\\")) return href;
  if (isProtocolRelativeWebUrl(href)) return null;
  const absolute = absolutePath(href);
  if (absolute) return absolute;
  if (href.startsWith("#") || /^[a-z][a-z\d+.-]*:/i.test(href)) return null;
  return href;
};

interface MarkdownNode {
  tagName?: string;
  properties?: { href?: unknown };
  children?: MarkdownNode[];
}

export function linksToLocalFile(node: unknown): boolean {
  const { tagName, properties, children } = node as MarkdownNode;
  if (tagName === "a") return localFilePath(String(properties?.href ?? "")) !== null;
  return Boolean(children?.some(linksToLocalFile));
}

export function chatUrlTransform(value: string, key = "href"): string {
  if (looksLikeThreadRefUrl(value) || isPlaceUrl(value)) return value;
  const url = restorePercentEncodedBackslashes(value);
  if (/^file:\/\//i.test(url) || WINDOWS_PATH.test(url) || url.startsWith("\\\\")) {
    return localFilePath(url) ? url : "";
  }
  if (key === "href" && /^obsidian:\/\//i.test(value)) return value;
  return defaultUrlTransform(value);
}

export const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;
