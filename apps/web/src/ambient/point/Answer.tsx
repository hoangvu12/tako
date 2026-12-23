import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const PLUGINS = [remarkGfm];

/** A bot's words, written in Markdown. Its pictures stay as their descriptions: a small chat fetches nothing. */
export const Answer = memo(function Answer({ text, onLink }: { text: string; onLink: (url: string) => void }) {
  const components: Components = {
    a: ({ href, children }) => /^(https?|mailto):/i.test(href ?? "")
      ? <a href={href} onClick={(event) => { event.preventDefault(); onLink(href!); }}>{children}</a>
      : <span>{children}</span>,
    img: ({ alt }) => <span>{alt}</span>,
  };
  return <Markdown remarkPlugins={PLUGINS} components={components}>{text}</Markdown>;
});
