import { useContext, type ReactNode } from "react";
import { GithubLink } from "@/components/organisms/message-cards/PullRequestCard";
import { githubRefFromProps, parsePullRequestUrl } from "../../../../../../packages/shared/github-refs";
import { looksLikeThreadRefUrl, parseThreadRefUrl, resolveThreadRefAddress } from "@/lib/thread-refs";
import { isPlaceUrl, parsePlaceUrl } from "../../../../../../packages/shared/app-places";
import { AppPlaceChip } from "./AppPlaceChip";
import { LinkWithFavicon } from "./ChatLinks";
import { LinkHoverCard } from "./LinkHoverCard";
import { LocalFileButtonWithoutHref } from "./LocalFileButton";
import { fileName, localFilePath } from "./markdown-addresses";
import { deliveredCopy, MessageScopeContext } from "./message-scope";
import { ThreadLink } from "./ThreadRefs";
import { useThreadLinkMenu } from "./ThreadLinkMenu";

function bareUrlLabel(href: string, children: ReactNode): ReactNode {
  const text = typeof children === "string" ? children : Array.isArray(children) && children.length === 1 && typeof children[0] === "string" ? children[0] : null;
  if (text === null || text.replace(/\/$/, "") !== href.replace(/\/$/, "")) return children;
  try {
    const url = new URL(href);
    const path = url.pathname.replace(/\/$/, "");
    return `${url.host}${path}`;
  } catch {
    return children;
  }
}

export function MarkdownLink({ href, children, ...rest }: { href?: string; children?: ReactNode }) {
  const props = rest as Record<string, unknown>;
  const { threads, currentBotId, message, delivered } = useContext(MessageScopeContext);
  const openLinkMenu = useThreadLinkMenu(href);
  if (!href) return <span className="break-words">{children}</span>;
  if (isPlaceUrl(href)) {
    const link = parsePlaceUrl(href);
    return link ? <AppPlaceChip {...link} threadId={message?.threadId} /> : <span className="break-words">{children}</span>;
  }
  const address = parseThreadRefUrl(href);
  const ref = address ? resolveThreadRefAddress(threads, address, currentBotId) : null;
  if (ref) return <ThreadLink target={ref} ambiguous={ref.ambiguous}>{children}</ThreadLink>;
  if (address || looksLikeThreadRefUrl(href)) return <span className="break-words">{children}</span>;
  const localPath = localFilePath(href);
  if (localPath) {
    const copy = deliveredCopy(delivered, localPath);
    return <LocalFileButtonWithoutHref filePath={copy ?? localPath} name={copy ? fileName(localPath) : undefined} message={message}>{children}</LocalFileButtonWithoutHref>;
  }
  if (!/^https?:\/\//i.test(href)) {
    return (
      <a href={href} target="_blank" rel="noreferrer" dir="auto" className="chat-link link-pill">
        <span className="chat-link-text">{children}</span>
      </a>
    );
  }
  const chip = githubRefFromProps(props, href);
  const github = chip ?? parsePullRequestUrl(href);
  if (github) return <GithubLink address={github} ownWords={!chip} href={href} message={message} onContextMenu={openLinkMenu}>{children}</GithubLink>;
  return (
    <LinkHoverCard href={href}>
      {(hoverAnchor) => (
        <a {...hoverAnchor} onContextMenu={openLinkMenu ?? hoverAnchor.onContextMenu} href={href} target="_blank" rel="noreferrer" dir="auto" className="chat-link link-pill">
          <LinkWithFavicon href={href}>{bareUrlLabel(href, children)}</LinkWithFavicon>
        </a>
      )}
    </LinkHoverCard>
  );
}
