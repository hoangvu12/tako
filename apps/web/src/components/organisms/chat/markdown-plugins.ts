import type { Options as MarkdownOptions } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { remarkGithubRefs } from "../../../../../../packages/shared/github-refs";
import { windowsPathDestinations } from "../../../../../../packages/shared/markdown-windows-paths";

export const SPOILERS_NEED_TWO_TILDES = { singleTilde: false };

function remarkWindowsPathDestinationsAsTheServerDoes(this: { data(): object }) {
  const data = this.data() as { fromMarkdownExtensions?: unknown[] };
  (data.fromMarkdownExtensions ??= []).push(windowsPathDestinations);
}

function remarkSoftBreaks() {
  return (tree: { children?: any[] }) => {
    const visit = (node: { children?: any[] }) => {
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (child?.type !== "text" || !child.value.includes("\n")) {
          visit(child);
          return [child];
        }
        return (child.value as string).split("\n").flatMap((value, index) => [
          ...(index ? [{ type: "break" }] : []),
          ...(value ? [{ type: "text", value }] : []),
        ]);
      });
    };
    visit(tree);
  };
}

function unwrapLinkedImages() {
  return (tree: { children?: any[] }) => {
    const visit = (node: { children?: any[] }) => {
      if (!node.children) return;
      node.children = node.children.map((child) => {
        if (child?.type === "link" && child.children?.length === 1 && child.children[0]?.type === "image") {
          const image = child.children[0];
          return { ...image, data: { ...image.data, hProperties: { ...image.data?.hProperties, "data-open-url": child.url } } };
        }
        visit(child);
        return child;
      });
    };
    visit(tree);
  };
}

export const IMAGE_RUN = "data-image-run";

function imagesAlone(node: { type?: string; children?: any[] }): any[] | null {
  if (node.type !== "paragraph" || !node.children) return null;
  const images = node.children.filter((child) => child.type === "image" || child.type === "imageReference");
  const alone = images.length > 0 && node.children.every((child) => images.includes(child) || child.type === "break" || (child.type === "text" && !child.value.trim()));
  return alone ? images : null;
}

function remarkImageRuns() {
  return (tree: { children?: any[] }) => {
    const visit = (node: { children?: any[] }) => {
      if (!node.children) return;
      const out: any[] = [];
      let run: any[] = [];
      const close = () => {
        if (run.length) out.push({ type: "paragraph", children: run, data: { hName: "div", hProperties: { [IMAGE_RUN]: "true" } } });
        run = [];
      };
      for (const child of node.children) {
        const images = imagesAlone(child);
        if (images) {
          run.push(...images);
          continue;
        }
        close();
        visit(child);
        out.push(child);
      }
      close();
      node.children = out;
    };
    visit(tree);
  };
}

export const BASE_REMARK_PLUGINS: NonNullable<MarkdownOptions["remarkPlugins"]> = [[remarkGfm, SPOILERS_NEED_TWO_TILDES], remarkMath, remarkWindowsPathDestinationsAsTheServerDoes, unwrapLinkedImages, remarkSoftBreaks, remarkImageRuns, remarkGithubRefs];

export const COPY_REMARK_PLUGINS: NonNullable<MarkdownOptions["remarkPlugins"]> = [[remarkGfm, SPOILERS_NEED_TWO_TILDES], remarkMath, remarkSoftBreaks];
