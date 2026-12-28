import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { pastedTextFile } from "@/lib/composer-attachments";
import { keyIn, keyInSend, offerToSecretCard, openSecretCard, storeInVault, suggestedName, withVaultRef, type KeyInSend } from "@/lib/composer-secret";
import type { Message } from "@/state/store";
import type { FollowUp } from "../../../../../../packages/shared/follow-up";
import { vaultRef } from "../../../../../../packages/shared/vault-ref";

export type KeyGate = ReturnType<typeof useKeyGate>;

type Held = KeyInSend & { at: string; suggestedName: string; followUp: FollowUp | undefined; pasted?: { text: string; start: number; end: number } };

export function useKeyGate({ words, messages, botName, bots, removeFromDraft, replaceInDraft, landPaste, focus }: {
  words: { read: () => string; whole: () => string; subscribe: (listener: () => void) => () => void };
  messages: readonly Message[] | undefined;
  botName: string;
  bots: readonly string[];
  removeFromDraft: (key: string) => void;
  replaceInDraft: (key: string, replacement: string) => void;
  landPaste: (pasted: string, start: number, end: number) => void;
  focus: () => void;
}) {
  const [holding, setHeld] = useState<Held | null>(null);
  const areUnchanged = () => holding === null || holding.at === words.read();
  const held = useSyncExternalStore(words.subscribe, areUnchanged, areUnchanged) ? holding : null;
  const asking = useRef<Held | null>(null);
  useLayoutEffect(() => {
    asking.current = held;
    return () => { asking.current = null; };
  }, [held]);
  const [resend, setResend] = useState<{ followUp: FollowUp | undefined } | null>(null);
  const passing = useRef(false);
  const sendsAsIs = useRef(new Set<string>());

  const holds = (body: string, followUp: FollowUp | undefined): boolean => {
    const key = passing.current ? null : keyInSend(body, messages, sendsAsIs.current);
    setHeld(key && { ...key, at: words.read(), suggestedName: suggestedName(key.key, words.whole()), followUp });
    return key !== null;
  };
  const holdsPaste = (value: string, start: number, end: number): boolean => {
    const checkedOnSend = openSecretCard(messages) && !pastedTextFile(value);
    const key = checkedOnSend ? null : keyIn(value, sendsAsIs.current);
    if (key) setHeld({ key, cardId: null, at: words.read(), suggestedName: suggestedName(key, words.whole()), followUp: undefined, pasted: { text: value, start, end } });
    return key !== null;
  };
  const sendAsIs = (send: (followUp: FollowUp | undefined) => void, followUp: FollowUp | undefined) => {
    passing.current = true;
    try { send(followUp); } finally { passing.current = false; }
  };

  const card = held?.cardId ? messages?.find((message) => message.id === held.cardId)?.secret?.label : undefined;
  const dismiss = () => { setHeld(null); focus(); };
  const storeAndSend = async (stored: Held, name: string) => {
    await storeInVault(name, stored.key, bots);
    if (asking.current !== stored) return;
    flushSync(() => {
      setHeld(null);
      if (stored.pasted) landPaste(withVaultRef(stored.pasted.text, stored.key, name), stored.pasted.start, stored.pasted.end);
      else replaceInDraft(stored.key, vaultRef(name));
      setResend({ followUp: stored.followUp });
    });
  };
  const keepOut = ({ key, cardId }: Held) => {
    setHeld(null);
    offerToSecretCard(cardId!, key);
    removeFromDraft(key);
  };
  const goAsIs = (going: Held, send: (followUp: FollowUp | undefined) => void) => {
    setHeld(null);
    if (!going.pasted) return sendAsIs(send, going.followUp);
    sendsAsIs.current.add(going.key);
    landPaste(going.pasted.text, going.pasted.start, going.pasted.end);
    focus();
  };

  return {
    holds, holdsPaste, held, card, botName, resend, resent: () => setResend(null), sendAsIs, storeAndSend, keepOut, goAsIs, dismiss,
    dialogOpen: Boolean(held && !held.cardId), dismissCard: held && card ? dismiss : null,
  };
}
