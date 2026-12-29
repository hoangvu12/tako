import { useState, type ReactElement, type ReactNode } from "react";
import { HoverCard, type HoverCardAnchor } from "@/components/molecules/HoverCard";
import type { GithubRef } from "../../../../../../packages/shared/github-refs";
import { useLinkPreview } from "@/state/server-data/link-previews";
import { LinkPreviewCard } from "./LinkPreviewCard";

export const HOVER_OPEN_DELAY_MS = 350;
export const HOVER_CLOSE_GRACE_MS = 150;
export const PREVIEW_WAIT_MS = 1200;
const READY_CARD_OPEN_DELAY_MS = 150;
const READY_CARD_CLOSE_GRACE_MS = 200;

export function LinkHoverCard({ href, github, readyCard, children }: {
  href: string;
  github?: GithubRef | null;
  readyCard?: ReactNode;
  children: (anchor: HoverCardAnchor) => ReactElement;
}) {
  const isReadyMade = Boolean(readyCard);
  const [isWanted, setWanted] = useState(false);
  const preview = useLinkPreview(isWanted && !isReadyMade ? href : undefined);
  return (
    <HoverCard
      openAfterMs={isReadyMade ? READY_CARD_OPEN_DELAY_MS : HOVER_OPEN_DELAY_MS}
      closeAfterMs={isReadyMade ? READY_CARD_CLOSE_GRACE_MS : HOVER_CLOSE_GRACE_MS}
      isReady={isReadyMade || preview !== undefined}
      readyWithinMs={PREVIEW_WAIT_MS}
      onComing={() => setWanted(true)}
      card={readyCard ?? <LinkPreviewCard href={href} github={github} preview={preview ?? null} />}
      className="link-preview"
      data-link-preview=""
      data-pull-preview={isReadyMade ? "" : undefined}
    >
      {children}
    </HoverCard>
  );
}
