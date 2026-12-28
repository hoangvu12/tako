const setValue = typeof HTMLTextAreaElement !== "undefined"
  ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  : undefined;

export function typeInto(field: HTMLTextAreaElement, text: string): void {
  if (field.value === text) return;
  setValue?.call(field, text);
  field.setSelectionRange(text.length, text.length);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The native field refuses any number below the highest it has taken since the app started. */
let textSeq = 0;
export function nextTextSeq(): number {
  textSeq += 1;
  return textSeq;
}

/** Older apps send no edit revision with dictation and autocorrection. */
export const SENT_ECHO_MS = 1500;
const SEND_TAKE_MS = 1000;

export function sendClearing(answer: (flight: number, took: boolean) => void = () => {}) {
  let tapped: { text: string; at: number; edit: number; flight?: number } | null = null;
  let sent: { id: number; text: string; until: number; edit: number } | null = null;
  const refuse = () => { if (tapped?.flight !== undefined) answer(tapped.flight, false); tapped = null; };
  return {
    tapped(text: string, now: number, edit: number, flight?: number) {
      refuse();
      tapped = text.trim() || flight !== undefined ? { text, at: now, edit, ...(flight !== undefined ? { flight } : {}) } : null;
    },
    refused() { refuse(); },
    taken(value: string, now: number) {
      if (!tapped) return null;
      if (value.trim() !== "") {
        if (now - tapped.at > SEND_TAKE_MS) refuse();
        return null;
      }
      if (tapped.flight !== undefined) answer(tapped.flight, true);
      sent = { id: nextTextSeq(), text: tapped.text, edit: tapped.edit, until: now + SENT_ECHO_MS };
      tapped = null;
      return sent;
    },
    cleared(id: number) { if (sent && id >= sent.id) sent = null; },
    echo(text: string, now: number): { taken: boolean } | null {
      const old = (from: string) => {
        const before = from.trimEnd();
        let same = 0;
        while (same < before.length && same < text.length && text[same] === before[same]) same += 1;
        return text.trim() !== "" && same >= Math.ceil(before.length * 0.6) && same >= before.length - 32;
      };
      if (tapped && now - tapped.at <= SEND_TAKE_MS && old(tapped.text)) return { taken: false };
      return sent && now <= sent.until && old(sent.text) ? { taken: true } : null;
    },
  };
}
