// Spoken answers to a permission card. Anything
// else is read as a reply to the bot, not as consent, an approval must
// never be granted by a sentence that merely contained the word "sure".
export const YES = /^(yes|yeah|yep|yup|sure|ok|okay|go ahead|do it|allow|approve|approved|fine|please do)\b/i;
export const NO = /^(no|nope|don'?t|do not|stop|deny|denied|cancel|never|skip it)\b/i;

/** On a Live call these only hedge: "okay…" then a pause then "wait, what
 * does it delete?", a bystander's "okay", or the voice's own "Okay, I need
 * your permission" heard back through a phone's speaker. They are filler
 * there, never the answer; a clear yes or no after them still counts. */
const LIVE_HEDGES = /^(?:(?:um+|uh+|er+|so|well|hmm+|ok|okay|sure|fine)(?:[\s,.!?-]+|$))+/i;
// A Live approval grants the entire action on the card. Extra conditions,
// questions or corrections are not permission for that unchanged action.
const LIVE_YES = /^(?:yes|yeah|yep|yup|go ahead|do it|allow(?: it)?|approve(?: it)?|approved|please do)(?:[\s,]+(?:please|go ahead|do it))*[.!]*$/i;

const ONLY_NO = /^(?:no|nope|don'?t|do not|stop|deny(?: it)?|denied|cancel(?: it)?|never|skip it)(?:[\s,]+(?:no|thanks|thank you|please|don'?t|do not|do (?:it|that)|stop(?: it)?|cancel(?: it)?|it|that))*[.!]*$/i;

const ONLY_STOP = /^(?:(?:no|nope)[\s,.!]+)*stop(?:[\s,.!]+(?:it|that|no|now|right now|everything|all|please|thanks|thank you|stop(?: it)?))*[.!]*$/i;
const STOP_FIRST = /^(?:(?:no|nope)[\s,.!]+)*stop\b/i;

export function isOnlyStop(text: string): boolean {
  return ONLY_STOP.test(text.trim().replace(LIVE_HEDGES, ""));
}

export function beginsWithStop(text: string): boolean {
  return STOP_FIRST.test(text.trim().replace(LIVE_HEDGES, ""));
}

export function isOnlyYesOrNo(text: string): boolean {
  const said = text.trim().replace(LIVE_HEDGES, "");
  return LIVE_YES.test(said) || ONLY_NO.test(said);
}

/** "allow", "deny", or null when the words are not a clear decision. The
 * answer must open the utterance; filler before it ("uh, yes") is dropped.
 * A call's microphone stays open while the voice speaks and it decides
 * after a short quiet window, so hedges never decide. */
export function spokenConsent(text: string): "allow" | "deny" | null {
  const said = text.trim().replace(LIVE_HEDGES, "");
  if (LIVE_YES.test(said)) return "allow";
  if (NO.test(said)) return "deny";
  return null;
}
