import type { MouseEvent, ReactNode } from "react";
import type { PullRequest } from "../../../../../../packages/shared/pull-request";
import type { GithubRef } from "../../../../../../packages/shared/github-refs";
import { activeLocale, t } from "@/lib/i18n";
import { usePullRequest } from "@/state/server-data/pull-requests";
import { GitBranch, Github } from "@/icons";
import { GITHUB_REF_CLASS, LinkWithFavicon } from "@/components/organisms/chat/ChatLinks";
import { LinkHoverCard } from "@/components/organisms/chat/LinkHoverCard";
import { GITHUB_REF_ICONS } from "@/components/organisms/chat/LinkPreviewCard";
import type { MessageAttachmentContext } from "@/components/organisms/attachments/message-file";
import "@/styles/pull-request.css";

const TINTS = 4;
const tintOf = (login: string): number => [...login].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 9973, 0) % TINTS;

const STATE_LABEL = {
  open: "pullRequest.state.open",
  draft: "pullRequest.state.draft",
  merged: "pullRequest.state.merged",
  closed: "pullRequest.state.closed",
} as const;

export function PullRequestCard({ pull, address }: { pull: PullRequest; address: GithubRef }) {
  const { author } = pull;
  const lines = new Intl.NumberFormat(activeLocale());
  return (
    <a href={address.url} target="_blank" rel="noreferrer" data-pull-state={pull.state} className="pull-request-card">
      <span className="pull-request-bar">
        <span dir="ltr" className="pull-request-id">
          <span className="pull-request-host"><Github size={14} aria-hidden="true" /></span>
          <span className="pull-request-repo">{address.owner}/{address.repo}</span>
          <span className="pull-request-number">#{address.number}</span>
        </span>
        <span className="pull-request-state">{t(STATE_LABEL[pull.state])}</span>
      </span>
      <span className="pull-request-body">
        <span dir="auto" className="pull-request-title">{pull.title}</span>
        {pull.description && <span dir="auto" className="pull-request-description"><span>{pull.description}</span></span>}
      </span>
      <span className="pull-request-foot">
        <span className="pull-request-meta">
          <span className="pull-request-author">
            <span aria-hidden="true" data-tint={tintOf(author.login)} className="pull-request-face">{author.login.replaceAll("-", "").slice(0, 2).toUpperCase()}</span>
            <span className="truncate">{author.you ? t("sidebar.people.you", { name: author.login }) : author.login}</span>
          </span>
          <span aria-hidden="true" className="pull-request-dot">·</span>
          <span dir="ltr" title={`${pull.head} → ${pull.base}`} className="pull-request-branch">
            <GitBranch size={14} aria-hidden="true" className="shrink-0" />
            <span className="pull-request-head">{pull.head}</span>
            <span className="pull-request-to">→</span>
            <span className="pull-request-base">{pull.base}</span>
          </span>
        </span>
        <span dir="ltr" className="pull-request-lines"><span>+{lines.format(pull.additions)}</span><span>−{lines.format(pull.deletions)}</span></span>
      </span>
    </a>
  );
}

function LoadingCard() {
  return (
    <div aria-busy="true" className="pull-request-card pull-request-loading">
      <span className="pull-request-bar"><i style={{ width: 20, height: 20, borderRadius: 6 }} /><i style={{ width: "46%", height: 13 }} /><i style={{ width: 54, height: 22, borderRadius: 999, marginInlineStart: "auto" }} /></span>
      <span className="pull-request-body"><i style={{ width: "86%", height: 16 }} /><i style={{ width: "94%", height: 13 }} /><i style={{ width: "68%", height: 13 }} /></span>
      <span className="pull-request-foot"><i style={{ width: "54%", height: 14 }} /><i style={{ width: 48, height: 14 }} /></span>
    </div>
  );
}

export function PullRequestBlock({ address, message }: { address: GithubRef; message: MessageAttachmentContext }) {
  const { pull, place } = usePullRequest(address, message);
  return (
    <article ref={place} className="pull-request">
      {pull ? <PullRequestCard pull={pull} address={address} /> : <LoadingCard />}
    </article>
  );
}

export function GithubLink({ address, ownWords, href, message, onContextMenu, children }: {
  address: GithubRef; href: string; message: MessageAttachmentContext | undefined;
  ownWords: boolean;
  onContextMenu: ((event: MouseEvent<HTMLElement>) => void) | undefined;
  children: ReactNode;
}) {
  const { pull, place } = usePullRequest(address, message);
  const Icon = GITHUB_REF_ICONS[address.kind];
  return (
    <LinkHoverCard href={href} github={ownWords ? null : address} readyCard={pull && <div className="pull-request"><PullRequestCard pull={pull} address={address} /></div>}>
      {(hoverAnchor) => {
        const anchor = { ...hoverAnchor, onContextMenu: onContextMenu ?? hoverAnchor.onContextMenu, href, target: "_blank", rel: "noreferrer", "data-pull-state": pull?.state };
        return ownWords ? (
          <a {...anchor} dir="auto" className="chat-link link-pill">
            <LinkWithFavicon href={href} mark={pull && <Icon size={16} aria-hidden="true" className="ui-icon" />} words={place}>{children}</LinkWithFavicon>
          </a>
        ) : (
          <a {...anchor} dir="ltr" data-github-ref={address.kind} className={GITHUB_REF_CLASS}>
            <Icon size={13} aria-hidden="true" className="relative -top-[0.5px] shrink-0 self-center text-ink-tertiary" />
            <span ref={place}>{children}</span>
          </a>
        );
      }}
    </LinkHoverCard>
  );
}
