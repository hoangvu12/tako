import { publishedCode, NOVA_3_LANGUAGES } from "../languages.ts";
import { openSocket, refusedBy } from "../service-socket.ts";
import type { DictationService } from "./contract.ts";
import { LiveLine, type Trouble } from "./live-line.ts";

type Message = { type?: string; is_final?: boolean; channel?: { alternatives?: Array<{ transcript?: string }> } };

class DeepgramLine extends LiveLine<Message> {
  private settled = 0;

  sound(pcm: Uint8Array): void {
    if (pcm.length) this.send(pcm);
  }

  protected askForTheRest(): void {
    this.send({ type: "CloseStream" });
  }

  protected receive({ type, is_final: final = false, channel }: Message): void {
    const text = channel?.alternatives?.[0]?.transcript;
    if (type !== "Results" || text === undefined) return;
    this.heard(this.settled, text, final);
    if (final) this.settled += 1;
  }

  protected closedBy(): Trouble {
    return "service";
  }
}

export const createDeepgramDictation = (url: string): DictationService => ({
  id: "deepgram",
  words: "live",
  open: ({ key, language }, on, signal) => {
    const query = new URLSearchParams({
      model: "nova-3", language: publishedCode(NOVA_3_LANGUAGES, language) ?? "multi",
      encoding: "linear16", sample_rate: "16000", channels: "1",
      interim_results: "true", smart_format: "true", endpointing: "300", mip_opt_out: "true",
    });
    return openSocket({
      url: `${url}?${query}`,
      headers: { authorization: `Token ${key}` },
      signal,
      log: () => {},
      // Deepgram's 429 is too many requests at once, not an empty account.
      refusedBy: (status) => status === 429 ? "service" : refusedBy(status),
      line: { onOpen: (ws) => new DeepgramLine(ws, on) },
    });
  },
});
