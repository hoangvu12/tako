import { useEffect, useRef, useState } from "react";
import { HOME, type ConnectAppsPage } from "./open";

export function useConnectAppsNav(requested: ConnectAppsPage, nonce: number, stacked: boolean) {
  const [page, setPage] = useState<ConnectAppsPage>(requested);
  const [trail, setTrail] = useState<ConnectAppsPage[]>([]);
  const [view, setView] = useState(0);
  // how the last page change went, so the new page slides in from the side it came from, as settings' panes do
  const [nav, setNav] = useState<"push" | "pop" | "swap" | null>(null);
  const opened = useRef({ requested, nonce });
  useEffect(() => {
    setPage(requested);
    setTrail([]);
    setNav(null);
    // a new open of a mounted window is a new view; the mount itself keeps the layout its first frame drew
    if (opened.current.requested === requested && opened.current.nonce === nonce) return;
    opened.current = { requested, nonce };
    setView((count) => count + 1);
  }, [requested, nonce]);

  const go = (next: ConnectAppsPage) => {
    const isPush = next.kind === "detail" || (stacked && next.kind !== "home");
    setTrail((past) => isPush ? [...past, page] : []);
    setNav(isPush ? "push" : page.kind === "detail" ? "swap" : null);
    setPage(next);
    setView((count) => count + 1);
  };
  const back = () => {
    setPage(trail.at(-1) ?? HOME);
    setTrail((past) => past.slice(0, -1));
    setNav("pop");
    setView((count) => count + 1);
  };

  return { page, trail, view, nav, go, back };
}
