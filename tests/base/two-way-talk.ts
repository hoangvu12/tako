import type { Words } from "./pretend-engine.ts";

export type Knows = Record<string, (params: Record<string, any>) => unknown>;

export class TwoWayTalk {
  readonly #says: (words: Words) => void;
  readonly #waiting = new Map<number, (result: Record<string, any>) => void>();
  #asked = 1_000;

  constructor(says: (words: Words) => void) {
    this.#says = says;
  }

  tells(method: string, params: Words): void {
    this.#says({ jsonrpc: "2.0", method, params });
  }

  async asks(method: string, params: Words): Promise<Record<string, any>> {
    const id = this.#asked++;
    const answer = new Promise<Record<string, any>>((resolve) => this.#waiting.set(id, resolve));
    this.#says({ jsonrpc: "2.0", id, method, params });
    return await answer;
  }

  async answers(hears: AsyncIterable<Words>, knows: Knows): Promise<void> {
    const goesWrong = Promise.withResolvers<never>();
    const listens = async () => {
      for await (const { id, method, params, result } of hears) {
        if (method === undefined) this.#waiting.get(id as number)?.(result as Record<string, any>);
        else void Promise.resolve(knows[method as string]?.(params as Record<string, any>)).then((answer) => {
          if (id !== undefined) this.#says({ jsonrpc: "2.0", id, result: answer ?? {} });
        }).catch(goesWrong.reject);
      }
    };
    await Promise.race([listens(), goesWrong.promise]);
  }
}
