import type { IncomingMessage } from "node:http";

import { pressedByPerson, type RequestAuth } from "../../request-auth.ts";

/** Security: the only way to one is a person's press on "This is my voice, or the person speaking said yes", and only with one can a voice be made. */
export class SpeakerAgreed {
  readonly #at: number;
  private constructor(at: number) { this.#at = at; }

  get at(): number { return this.#at; }

  static byPress(auth: RequestAuth, req: IncomingMessage, desktopManaged: boolean): SpeakerAgreed | null {
    return pressedByPerson(auth, req, desktopManaged) ? new SpeakerAgreed(Date.now()) : null;
  }

  static savedFromPress({ agreedAt }: { agreedAt: number }): SpeakerAgreed {
    return new SpeakerAgreed(agreedAt);
  }
}
