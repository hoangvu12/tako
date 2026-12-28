import { useContext, type ReactNode } from "react";
import type { Components } from "react-markdown";
import { parseFenceInfo } from "@/lib/code-block";
import { CodeBlock } from "./CodeBlock";
import { MarkdownImage, MarkdownImageRun } from "./MarkdownImage";
import { MarkdownLink } from "./MarkdownLink";
import { linksToLocalFile } from "./markdown-addresses";
import { IMAGE_RUN } from "./markdown-plugins";
import { MarkdownTable } from "./MarkdownTable";
import { MentionChip } from "./MentionText";
import { MermaidDiagram } from "./MermaidDiagram";
import { MessageScopeContext } from "./message-scope";
import { Spoiler } from "./Spoiler";
import { blockDirection } from "./text-direction";
import { ThreadLink, threadLinkFromProps } from "./ThreadRefs";
import { WithRoomUnder } from "./UnderSentence";

interface BlockProps {
  node?: unknown;
  children?: ReactNode;
}

function MarkdownCode({ node, children }: BlockProps) {
  const child: any = Array.isArray(children) ? children[0] : children;
  const className: string = child?.props?.className ?? "";
  const { lang, wrap } = parseFenceInfo(/language-([^\s]+)/.exec(className)?.[1] ?? "", (node as { children?: { data?: { meta?: unknown } }[] })?.children?.[0]?.data?.meta);
  const flat = (n: any): string =>
    typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : (n?.props?.children ? flat(n.props.children) : "");
  const code = flat(child?.props?.children).replace(/\n$/, "");
  if (lang.trim().toLowerCase() === "mermaid") {
    return <MermaidDiagram code={code} />;
  }
  return <CodeBlock code={code} lang={lang} initialWrap={wrap} />;
}

function MarkdownMention({ name, children }: { name: string; children: ReactNode }) {
  const { mentionPeers } = useContext(MessageScopeContext);
  const bot = mentionPeers?.find((peer) => peer.color && peer.name === name);
  return bot?.color ? <MentionChip bot={{ ...bot, color: bot.color }} /> : children;
}

export const STABLE_MARKDOWN_COMPONENTS: Components = {
  pre: MarkdownCode,
  img: MarkdownImage,
  div(props) {
    if ((props as Record<string, unknown>)[IMAGE_RUN]) return <MarkdownImageRun node={props.node} />;
    const { node: _node, ...rest } = props;
    return <div {...rest} />;
  },
  code({ children }: { children?: ReactNode }) {
    return (
      <code dir="ltr" className="ui-code-chip break-words [unicode-bidi:isolate]">{children}</code>
    );
  },
  span(props) {
    const link = threadLinkFromProps(props as Record<string, unknown>);
    if (link) return <ThreadLink target={link.target} ambiguous={link.ambiguous}>{props.children}</ThreadLink>;
    const { node: _node, children, ...rest } = props;
    const mentioned = (props as Record<string, unknown>)["data-mention-bot"];
    if (typeof mentioned === "string") return <MarkdownMention name={mentioned}><span {...rest}>{children}</span></MarkdownMention>;
    return <span {...rest}>{children}</span>;
  },
  a: MarkdownLink,
  table({ node, children }: BlockProps) {
    return <MarkdownTable direction={blockDirection(node)}>{children}</MarkdownTable>;
  },
  th({ children }: { children?: ReactNode }) {
    return (
      <th className="border-b border-hairline/40 px-2 py-1.5 text-start font-semibold">{children}</th>
    );
  },
  td({ children }: { children?: ReactNode }) {
    return <td className="border-b border-hairline/20 px-2 py-1.5 align-top">{children}</td>;
  },
  p({ node, children }: BlockProps) {
    const paragraph = <p dir={blockDirection(node)}>{children}</p>;
    return linksToLocalFile(node) ? <WithRoomUnder>{paragraph}</WithRoomUnder> : paragraph;
  },
  li({ node, children, ...item }) {
    return <li {...item}>{linksToLocalFile(node) ? <WithRoomUnder>{children}</WithRoomUnder> : children}</li>;
  },
  ul({ node, children }: BlockProps) {
    return <ul dir={blockDirection(node)} className="list-disc space-y-1 ps-5">{children}</ul>;
  },
  ol({ node, children }: BlockProps) {
    return <ol dir={blockDirection(node)} className="list-decimal space-y-1 ps-5">{children}</ol>;
  },
  h1({ node, children }: BlockProps) {
    return <div dir={blockDirection(node)} data-md-h="1" className="mt-3 text-[18px] font-semibold">{children}</div>;
  },
  h2({ node, children }: BlockProps) {
    return <div dir={blockDirection(node)} data-md-h="2" className="mt-2 text-[16px] font-semibold">{children}</div>;
  },
  h3({ node, children }: BlockProps) {
    return <div dir={blockDirection(node)} data-md-h="3" className="mt-1.5 font-semibold">{children}</div>;
  },
  h4({ node, children }: BlockProps) {
    return <div dir={blockDirection(node)} data-md-h="4" className="mt-1.5 font-semibold">{children}</div>;
  },
  h5({ node, children }: BlockProps) {
    return <div dir={blockDirection(node)} data-md-h="5" className="mt-1.5 text-[14px] font-semibold">{children}</div>;
  },
  h6({ node, children }: BlockProps) {
    return <div dir={blockDirection(node)} data-md-h="6" className="mt-1.5 text-[14px] font-semibold text-ink-secondary">{children}</div>;
  },
  blockquote({ node, children }: BlockProps) {
    return (
      <blockquote dir={blockDirection(node)} className="border-s-2 border-hairline ps-3 text-ink-secondary">{children}</blockquote>
    );
  },
  del({ children }: { children?: ReactNode }) {
    return <Spoiler>{children}</Spoiler>;
  },
  hr() {
    return <hr className="border-hairline/40" />;
  },
};
