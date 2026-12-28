import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { useStore } from "@/state/store";
import { dismissKeyboard } from "./keyboard";
import type { MobilePlatform } from "./platform";

type Store = ReturnType<typeof useStore>;
type SignIn = { url: string; site: string; nonce: number };

export function useBrowserTakeover({ platform, rootRef, state, dispatch, onOwnerGone }: {
  platform: MobilePlatform;
  rootRef: RefObject<HTMLDivElement | null>;
  state: Store["state"];
  dispatch: Store["dispatch"];
  onOwnerGone: (botId: string) => void;
}) {
  const [asked, setAsked] = useState<{ botId: string; signIn: SignIn | null } | null>(null);
  const openTakeover = useCallback((botId: string, signIn: SignIn | null = null) => {
    if (rootRef.current) dismissKeyboard(platform, rootRef.current);
    setAsked({ botId, signIn });
  }, [platform, rootRef]);
  const closeTakeover = useCallback(() => setAsked(null), []);

  const lastSignIn = useRef(0);
  useEffect(() => {
    const focus = state.signInFocus;
    if (!focus || focus.consumed || focus.place !== "browser") return;
    if (lastSignIn.current === focus.requestId) return;
    lastSignIn.current = focus.requestId;
    openTakeover(focus.botId, { url: focus.url, site: focus.site, nonce: focus.requestId });
    dispatch({ type: "signInFocusConsumed", requestId: focus.requestId });
    dispatch({ type: "toggleSettings", open: false });
  }, [state.signInFocus, dispatch, openTakeover]);
  const isShowingSignIn = useCallback((requestId: number) => lastSignIn.current === requestId, []);

  const bot = asked ? state.bots.find((one) => one.id === asked.botId) : undefined;
  useEffect(() => {
    if (!asked || !state.hydrated || bot) return;
    setAsked(null);
    onOwnerGone(asked.botId);
  }, [asked, state.hydrated, bot, onOwnerGone]);

  return { takeover: asked && bot ? { bot, signIn: asked.signIn } : null, openTakeover, closeTakeover, isShowingSignIn };
}
