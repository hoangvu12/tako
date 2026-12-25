import { useLayoutEffect, useRef, type RefObject } from "react";
import { contentTop, growingReply, holdsLongReplies, readingInset, replyHoldTop } from "./reply-hold";

export const BOTTOM_FOLLOW_THRESHOLD = 4;

export function shouldResumeBottomFollow({
  following,
  previousScrollTop,
  scrollTop,
  distanceFromBottom,
}: {
  following: boolean;
  previousScrollTop: number;
  scrollTop: number;
  distanceFromBottom: number;
}): boolean {
  return !following && scrollTop > previousScrollTop && distanceFromBottom < BOTTOM_FOLLOW_THRESHOLD;
}

interface BottomFollowScroller {
  scrollHeight: number;
  scrollTo(options?: ScrollToOptions): void;
}

export function followBottomGrowth(scroller: BottomFollowScroller, following: boolean): boolean {
  if (!following) return false;
  scroller.scrollTo({ top: scroller.scrollHeight });
  return true;
}

export function growthHold(scroller: HTMLElement, transcript: HTMLElement): number | null {
  const reply = holdsLongReplies() ? growingReply(transcript) : null;
  if (!reply) return null;
  return replyHoldTop({ replyTop: contentTop(scroller, reply), inset: readingInset(scroller), end: scroller.scrollHeight - scroller.clientHeight, current: scroller.scrollTop });
}

export function useBottomFollowResize(
  scrollRef: RefObject<HTMLElement | null>,
  transcriptRef: RefObject<HTMLElement | null>,
  followingRef: RefObject<boolean>,
  observeKey: string | null,
  onHold?: () => void,
  onUnfollowedResize?: () => void,
  gliding?: RefObject<unknown>,
  glideFrom?: (from: number) => void,
): void {
  const hold = useRef(onHold);
  hold.current = onHold;
  const unfollowed = useRef(onUnfollowedResize);
  unfollowed.current = onUnfollowedResize;
  const glide = useRef(glideFrom);
  glide.current = glideFrom;
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const transcript = transcriptRef.current;
    if (!scroller || !transcript || observeKey === null) return;

    const observer = new ResizeObserver((entries) => {
      if (!followingRef.current) { unfollowed.current?.(); return; }
      if (gliding?.current != null) return;
      const top = growthHold(scroller, transcript);
      if (top === null) {
        const before = scroller.scrollTop;
        followBottomGrowth(scroller, followingRef.current);
        const rowsGrew = Boolean(entries?.length) && entries.every((entry) => entry.target === transcript);
        if (rowsGrew && scroller.scrollTop - before > 0.5) glide.current?.(before);
        return;
      }
      scroller.scrollTop = top;
      hold.current?.();
    });
    observer.observe(transcript);
    // the view getting shorter moves its end under the composer just as a taller transcript does: a phone's bottom inset
    // settling after the chat opened (a cold start into it), or its navigation bar changing
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [followingRef, observeKey, scrollRef, transcriptRef, gliding]);
}
